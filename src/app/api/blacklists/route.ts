import { NextRequest, NextResponse } from 'next/server';
import { authenticateRequest } from '../../../auth';
import { createDatabasePool } from '../../../db';
import { isSameOriginRequest } from '../../../csrf';
import { normalizeBlacklistPattern, type BlacklistKind } from '../../../services/leadBlacklist';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'no-store' };

async function admin(request: NextRequest, pool: ReturnType<typeof createDatabasePool>) {
  const user = await authenticateRequest(pool, request.headers.get('cookie'));
  if (!user) return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers }) };
  if (user.role !== 'admin') return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403, headers }) };
  return { user };
}

export async function GET(request: NextRequest) {
  const pool = createDatabasePool();
  try {
    const auth = await admin(request, pool);
    if ('error' in auth) return auth.error;
    const [prefixes, domains] = await Promise.all([
      pool.query(`SELECT b.id,b.pattern,b.reason,b.active,b.created_at,u.email AS created_by,
        (SELECT COUNT(*)::int FROM extracted_emails e
         WHERE e.status <> 'suppressed' AND public.leadpulse_blacklist_match(split_part(e.email,'@',1),b.pattern,'prefix')) AS matched_count
        FROM lead_email_prefix_blacklist b LEFT JOIN users u ON u.id=b.created_by_user_id ORDER BY b.created_at DESC,b.id DESC`),
      pool.query(`SELECT b.id,b.pattern,b.reason,b.active,b.created_at,u.email AS created_by,
        (SELECT COUNT(*)::int FROM extracted_emails e
         WHERE e.status <> 'suppressed' AND public.leadpulse_blacklist_match(e.domain,b.pattern,'domain')) AS matched_count
        FROM lead_domain_blacklist b LEFT JOIN users u ON u.id=b.created_by_user_id ORDER BY b.created_at DESC,b.id DESC`),
    ]);
    return NextResponse.json({ prefixes: prefixes.rows, domains: domains.rows }, { headers });
  } catch {
    return NextResponse.json({ error: 'Unable to load blacklists' }, { status: 500, headers });
  } finally { await pool.end(); }
}

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers });
  const pool = createDatabasePool();
  const client = await pool.connect();
  try {
    const auth = await admin(request, pool);
    if ('error' in auth) return auth.error;
    const body = await request.json() as { kind?: unknown; pattern?: unknown; reason?: unknown };
    const kind = body.kind;
    if (kind !== 'prefix' && kind !== 'domain') return NextResponse.json({ error: 'Invalid blacklist kind' }, { status: 400, headers });
    if (typeof body.pattern !== 'string' || typeof body.reason !== 'string' || !body.reason.trim()) {
      return NextResponse.json({ error: 'Pattern and reason are required' }, { status: 400, headers });
    }
    let pattern: string;
    try { pattern = normalizeBlacklistPattern(body.pattern, kind as BlacklistKind); }
    catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : 'Invalid pattern' }, { status: 400, headers }); }
    const reason = body.reason.trim().slice(0, 200);
    await client.query('BEGIN');
    const table = kind === 'prefix' ? 'lead_email_prefix_blacklist' : 'lead_domain_blacklist';
    const inserted = await client.query(
      `INSERT INTO ${table}(pattern,reason,created_by_user_id) VALUES($1,$2,$3) RETURNING id,pattern,reason,active,created_at`,
      [pattern, reason, auth.user.id],
    );
    const rule = inserted.rows[0];
    const matchColumn = kind === 'prefix' ? `public.leadpulse_blacklist_match(split_part(email,'@',1),$1,'prefix')` : `public.leadpulse_blacklist_match(domain,$1,'domain')`;
    const updated = await client.query(
      `UPDATE extracted_emails SET status='junk',error_message=$2,locked_at=NULL,lease_expires_at=NULL,available_at=NULL,updated_at=NOW()
       WHERE status <> 'suppressed' AND ${matchColumn}`,
      [pattern, `Admin blacklist ${kind}: ${pattern} — ${reason}`],
    );
    await client.query('COMMIT');
    return NextResponse.json({ rule, kind, leadsMarkedJunk: updated.rowCount ?? 0 }, { status: 201, headers });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    const code = (error as { code?: string })?.code;
    if (code === '23505') return NextResponse.json({ error: 'That blacklist pattern already exists' }, { status: 409, headers });
    return NextResponse.json({ error: 'Unable to create blacklist rule' }, { status: 500, headers });
  } finally { client.release(); await pool.end(); }
}

export async function PATCH(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers });
  const pool = createDatabasePool();
  try {
    const auth = await admin(request, pool);
    if ('error' in auth) return auth.error;
    const body = await request.json() as { kind?: unknown; id?: unknown; active?: unknown };
    if ((body.kind !== 'prefix' && body.kind !== 'domain') || !Number.isSafeInteger(body.id) || typeof body.active !== 'boolean') {
      return NextResponse.json({ error: 'Kind, rule ID and active state are required' }, { status: 400, headers });
    }
    const table = body.kind === 'prefix' ? 'lead_email_prefix_blacklist' : 'lead_domain_blacklist';
    const result = await pool.query(`UPDATE ${table} SET active=$2,updated_at=NOW() WHERE id=$1 RETURNING id,pattern,reason,active`, [body.id, body.active]);
    if (!result.rowCount) return NextResponse.json({ error: 'Blacklist rule not found' }, { status: 404, headers });
    return NextResponse.json({ rule: result.rows[0] }, { headers });
  } catch {
    return NextResponse.json({ error: 'Unable to update blacklist rule' }, { status: 500, headers });
  } finally { await pool.end(); }
}

export async function DELETE(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers });
  const pool = createDatabasePool();
  try {
    const auth = await admin(request, pool);
    if ('error' in auth) return auth.error;
    const body = await request.json() as { kind?: unknown; id?: unknown };
    if ((body.kind !== 'prefix' && body.kind !== 'domain') || !Number.isSafeInteger(body.id)) {
      return NextResponse.json({ error: 'Kind and rule ID are required' }, { status: 400, headers });
    }
    const table = body.kind === 'prefix' ? 'lead_email_prefix_blacklist' : 'lead_domain_blacklist';
    const result = await pool.query(`DELETE FROM ${table} WHERE id=$1 RETURNING id`, [body.id]);
    if (!result.rowCount) return NextResponse.json({ error: 'Blacklist rule not found' }, { status: 404, headers });
    return NextResponse.json({ deleted: true, note: 'Previously marked junk leads remain junk.' }, { headers });
  } catch {
    return NextResponse.json({ error: 'Unable to delete blacklist rule' }, { status: 500, headers });
  } finally { await pool.end(); }
}
