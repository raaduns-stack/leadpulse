import { NextRequest, NextResponse } from 'next/server';
import { createDatabasePool } from '../../../../db.js';
import { authenticateRequest } from '../../../../auth.js';

export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  const pool = createDatabasePool();
  try {
    const user = await authenticateRequest(pool, request.headers.get('cookie'));
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    return NextResponse.json({ user });
  } catch {
    return NextResponse.json({ error: 'Authentication service unavailable' }, { status: 503 });
  } finally {
    await pool.end();
  }
}
