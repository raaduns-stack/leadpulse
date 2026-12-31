import { NextRequest, NextResponse } from 'next/server';
import { authenticateRequest } from '../../../auth';
import { createDatabasePool } from '../../../db';
import { isSameOriginRequest } from '../../../csrf';
import { toCsv } from '../../../services/gate5Csv';
import { blockListmonkDomain, blockListmonkEmail } from '../../../services/listmonk';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const noStore = { 'Cache-Control': 'no-store' };
const columns = ['email','domain','full_name','job_title','company_name','industry','employee_count','location','status','mx_valid','smtp_status','discovered_at'] as const;
const allowedStatuses = ['pending','processing','valid','enriched','invalid','junk','catch_all'];

export async function GET(request: NextRequest) {
  const pool = createDatabasePool();
  try {
    const user = await authenticateRequest(pool, request.headers.get('cookie'));
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: noStore });
    const params = request.nextUrl.searchParams;
    const search = (params.get('q') ?? '').trim().slice(0, 200);
    const status = (params.get('status') ?? 'all').trim();
    const csv = params.get('format') === 'csv';
    if (status !== 'all' && !allowedStatuses.includes(status)) return NextResponse.json({ error: 'Invalid status filter' }, { status: 400, headers: noStore });
    const limit = Math.min(200, Math.max(1, Number.parseInt(params.get('limit') ?? '50', 10) || 50));
    const offset = Math.min(100000, Math.max(0, Number.parseInt(params.get('offset') ?? '0', 10) || 0));
    const filters = [`NOT EXISTS (SELECT 1 FROM suppression_list s WHERE (s.email IS NOT NULL AND lower(s.email)=lower(e.email)) OR (s.domain IS NOT NULL AND lower(s.domain)=lower(e.domain)))`];
    const values: unknown[] = [];
    if (status !== 'all') { values.push(status); filters.push(`e.status = $${values.length}`); }
    if (search) { values.push('%' + search + '%'); filters.push(`(e.email ILIKE $${values.length} OR e.domain ILIKE $${values.length} OR COALESCE(e.full_name,'') ILIKE $${values.length} OR COALESCE(e.company_name,'') ILIKE $${values.length} OR COALESCE(e.job_title,'') ILIKE $${values.length} OR COALESCE(e.industry,'') ILIKE $${values.length} OR COALESCE(e.location,'') ILIKE $${values.length} OR COALESCE(e.keyword,'') ILIKE $${values.length})`); }
    if (csv) filters.push(`e.status IN ('valid','enriched')`);
    const where = filters.join(' AND ');
    const result = await pool.query(
      `SELECT e.id,e.email,e.domain,e.full_name,e.job_title,e.company_name,e.industry,e.employee_count,e.location,e.status,e.mx_valid,e.smtp_status,e.discovered_at FROM extracted_emails e WHERE ${where} ORDER BY e.discovered_at DESC,e.id DESC ${csv ? '' : `LIMIT ${limit} OFFSET ${offset}`}`,
      values,
    );
    if (csv) return new NextResponse(toCsv(result.rows, [...columns]), { headers: { ...noStore, 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="leadpulse-valid-leads.csv"' } });
    const count = await pool.query(`SELECT COUNT(*)::int AS total FROM extracted_emails e WHERE ${where}`, values);
    return NextResponse.json({ leads: result.rows, total: count.rows[0]?.total ?? 0, limit, offset }, { headers: noStore });
  } catch {
    return NextResponse.json({ error: 'Unable to load leads' }, { status: 500, headers: noStore });
  } finally { await pool.end(); }
}

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: noStore });
  const pool = createDatabasePool();
  const client = await pool.connect();
  let email = '';
  let domain = '';
  let listmonkUpdated = false;
  try {
    const user = await authenticateRequest(pool, request.headers.get('cookie'));
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: noStore });
    if (!['admin','operator'].includes(user.role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: noStore });
    const body = await request.json() as { email?: unknown; domain?: unknown; reason?: unknown };
    email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    domain = typeof body.domain === 'string' ? body.domain.trim().toLowerCase().replace(/^\.+|\.+$/g, '') : '';
    const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 100) : 'manual';
    if ((!email && !domain) || (email && domain) || (email && (email.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) || (domain && (domain.length > 253 || !/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/i.test(domain)))) {
      return NextResponse.json({ error: 'Provide one valid email or domain suppression target' }, { status: 400, headers: noStore });
    }
    if (!reason) return NextResponse.json({ error: 'A suppression reason is required' }, { status: 400, headers: noStore });
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [email || domain]);
    const existing = email
      ? await client.query('SELECT id FROM suppression_list WHERE lower(email)=lower($1) FOR UPDATE', [email])
      : await client.query('SELECT id FROM suppression_list WHERE lower(domain)=lower($1) FOR UPDATE', [domain]);
    let suppressionId: number;
    if (existing.rowCount) {
      suppressionId = Number(existing.rows[0].id);
      await client.query(`UPDATE suppression_list SET reason=$2,source='leads_explorer',updated_at=NOW(),created_by_user_id=$3 WHERE id=$1`, [suppressionId, reason, user.id]);
    } else {
      const inserted = await client.query(
        `INSERT INTO suppression_list(email,domain,reason,source,created_by_user_id) VALUES($1,$2,$3,'leads_explorer',$4) RETURNING id`,
        [email || null, domain || null, reason, user.id],
      );
      suppressionId = Number(inserted.rows[0].id);
    }
    const target = email ? 'lower(email)=lower($1)' : 'lower(domain)=lower($1)';
    const applied = await client.query(
      `UPDATE extracted_emails SET status='suppressed',locked_at=NULL,lease_expires_at=NULL,updated_at=NOW() WHERE ${target} AND status <> 'suppressed'`,
      [email || domain],
    );
    await client.query(
      `INSERT INTO suppression_audit(suppression_id,actor_user_id,action,target_email,target_domain,reason,source) VALUES($1,$2,$3,$4,$5,$6,'leads_explorer')`,
      [suppressionId, user.id, existing.rowCount ? 'updated' : 'created', email || null, domain || null, reason],
    );
    await client.query(
      `INSERT INTO suppression_audit(suppression_id,actor_user_id,action,target_email,target_domain,reason,source) VALUES($1,$2,'applied_to_leads',$3,$4,$5,'leads_explorer')`,
      [suppressionId, user.id, email || null, domain || null, reason],
    );
    await client.query('COMMIT');
    try {
      if (email) await blockListmonkEmail(email);
      else await blockListmonkDomain(domain);
      listmonkUpdated = true;
      await pool.query(
        `INSERT INTO suppression_audit(suppression_id,actor_user_id,action,target_email,target_domain,reason,source) VALUES($1,$2,'listmonk_blocked',$3,$4,$5,'listmonk')`,
        [suppressionId, user.id, email || null, domain || null, reason],
      );
    } catch {
      await pool.query(
        `INSERT INTO suppression_audit(suppression_id,actor_user_id,action,target_email,target_domain,reason,source) VALUES($1,$2,'listmonk_sync_failed',$3,$4,$5,'listmonk')`,
        [suppressionId, user.id, email || null, domain || null, reason],
      ).catch(() => undefined);
    }
    return NextResponse.json({ suppressed: true, email: email || null, domain: domain || null, leadsUpdated: applied.rowCount ?? 0, listmonkUpdated }, { headers: noStore });
  } catch {
    await client.query('ROLLBACK').catch(() => undefined);
    return NextResponse.json({ error: 'Unable to apply suppression' }, { status: 500, headers: noStore });
  } finally { client.release(); await pool.end(); }
}
