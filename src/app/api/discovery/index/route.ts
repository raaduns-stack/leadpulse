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

    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    const result = await indexSourceRecordIds(pool, body.cursor, body.limit ?? 1000);
    return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Source indexing failed';
    const status = /must be|invalid|between|positive BIGINT/.test(message) ? 400 : 502;
    return NextResponse.json({ error: message }, { status, headers: { 'Cache-Control': 'no-store' } });
  } finally {
    await pool.end();
  }
}
