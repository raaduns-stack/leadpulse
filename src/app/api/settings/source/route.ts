import { NextRequest, NextResponse } from 'next/server';
import { authenticateRequest } from '../../../../auth';
import { createDatabasePool } from '../../../../db';
import { isSameOriginRequest } from '../../../../csrf';
import { encryptSecret } from '../../../../security';
import { toPublicSourceConnector, validateSourceConnectorInput } from '../../../../sourceConnector';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function forbidden() {
  return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: { 'Cache-Control': 'no-store' } });
}

async function adminStatus(request: NextRequest, pool: ReturnType<typeof createDatabasePool>) {
  const user = await authenticateRequest(pool, request.headers.get('cookie'));
  return !user ? 401 : user.role === 'admin' ? 0 : 403;
}

export async function GET(request: NextRequest) {
  const pool = createDatabasePool();
  try {
    const status = await adminStatus(request, pool);
    if (status) return NextResponse.json({ error: status === 401 ? 'Unauthorized' : 'Forbidden' }, { status, headers: { 'Cache-Control': 'no-store' } });
    const result = await pool.query('SELECT source_db_engine, source_db_host, source_db_port, source_db_name, source_db_schema, source_db_table, source_db_user, source_db_pass_enc, source_db_ssl, source_field_mapping FROM system_settings WHERE id = 1');
    if (result.rowCount !== 1) return NextResponse.json({ error: 'Settings are not initialized' }, { status: 503 });
    return NextResponse.json(toPublicSourceConnector(result.rows[0]), { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Unable to load source connector settings' }, { status: 500, headers: { 'Cache-Control': 'no-store' } });
  } finally {
    await pool.end();
  }
}

export async function PUT(request: NextRequest) {
  if (!isSameOriginRequest(request)) return forbidden();
  const pool = createDatabasePool();
  try {
    const status = await adminStatus(request, pool);
    if (status) return NextResponse.json({ error: status === 401 ? 'Unauthorized' : 'Forbidden' }, { status, headers: { 'Cache-Control': 'no-store' } });
    let input;
    try { input = validateSourceConnectorInput(await request.json()); }
    catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : 'Invalid settings' }, { status: 400 });
    }
    const encryptedPassword = input.password ? encryptSecret(input.password) : null;
    const result = await pool.query(
      `UPDATE system_settings
          SET source_db_engine = $1, source_db_host = $2, source_db_port = $3,
              source_db_name = $4, source_db_schema = $5, source_db_table = $6,
              source_db_user = $7, source_db_ssl = $8, source_field_mapping = $9::jsonb,
              source_db_pass_enc = CASE
                WHEN $10::boolean THEN NULL
                WHEN $11::text IS NOT NULL THEN $11
                ELSE source_db_pass_enc
              END,
              updated_at = NOW()
        WHERE id = 1
        RETURNING source_db_engine, source_db_host, source_db_port, source_db_name,
                  source_db_schema, source_db_table, source_db_user, source_db_pass_enc,
                  source_db_ssl, source_field_mapping`,
      [input.engine, input.host, input.port, input.database, input.schema, input.table,
       input.username, input.ssl, JSON.stringify(input.fieldMapping), input.clearPassword === true, encryptedPassword],
    );
    if (result.rowCount !== 1) return NextResponse.json({ error: 'Settings are not initialized' }, { status: 503 });
    return NextResponse.json(toPublicSourceConnector(result.rows[0]), { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Unable to save source connector settings' }, { status: 500, headers: { 'Cache-Control': 'no-store' } });
  } finally {
    await pool.end();
  }
}
