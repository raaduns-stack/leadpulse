import { NextRequest, NextResponse } from 'next/server';
import { authenticateRequest } from '../../../../auth';
import { createDatabasePool } from '../../../../db';
import { isSameOriginRequest } from '../../../../csrf';
import { indexSourceRecordIds } from '../../../../sourceIndexer';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const pool = createDatabasePool();
  try {
    const user = await authenticateRequest(pool, request.headers.get('cookie'));
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (user.role !== 'admin') return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const feature = await pool.query('SELECT discovery_enabled FROM system_settings WHERE id = 1');
    if (feature.rowCount !== 1 || feature.rows[0].discovery_enabled !== true) {
      return NextResponse.json({ error: 'Source indexing is disabled. Enable discovery explicitly in admin settings first.' }, { status: 409, headers: { 'Cache-Control': 'no-store' } });
    }

    let body: Record<string, unknown>;
    try {
      const parsed: unknown = await request.json();
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid body');
      body = parsed as Record<string, unknown>;
    } catch {
      return NextResponse.json({ error: 'A JSON body is required' }, { status: 400 });
    }
    if (body.confirm !== 'INDEX_SOURCE_IDS') {
      return NextResponse.json({ error: 'Explicit confirmation required: confirm must equal INDEX_SOURCE_IDS' }, { status: 400 });
    }
    const result = await indexSourceRecordIds(pool, body.cursor, body.limit ?? 1000);
    return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Source indexing failed';
    const status = /must be|invalid|between|positive BIGINT|Map the source/.test(message) ? 400 : 502;
    return NextResponse.json({ error: message }, { status, headers: { 'Cache-Control': 'no-store' } });
  } finally {
    await pool.end();
  }
}
