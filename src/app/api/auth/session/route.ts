import { NextRequest, NextResponse } from 'next/server';
import { createDatabasePool } from '../../../../db';
import { authenticateRequest } from '../../../../auth';

export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  let pool;
  try {
    pool = createDatabasePool();
    const user = await authenticateRequest(pool, request.headers.get('cookie'));
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    return NextResponse.json({ user }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Authentication service unavailable' }, { status: 503 });
  } finally {
    await pool?.end();
  }
}
