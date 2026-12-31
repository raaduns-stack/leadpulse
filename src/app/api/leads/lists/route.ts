import { NextRequest, NextResponse } from 'next/server';
import { authenticateRequest } from '../../../../auth';
import { createDatabasePool } from '../../../../db';
import { getListmonkLists } from '../../../../services/listmonk';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const pool = createDatabasePool();
  try {
    const user = await authenticateRequest(pool, request.headers.get('cookie'));
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const lists = await getListmonkLists();
    return NextResponse.json({ lists, configured: true }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Listmonk is unavailable or not configured' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  } finally { await pool.end(); }
}
