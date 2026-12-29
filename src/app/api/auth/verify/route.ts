import { NextRequest, NextResponse } from 'next/server';
import { createDatabasePool } from '../../../../db';
import { authenticateRequest } from '../../../../auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const pool = createDatabasePool();
  try {
    const user = await authenticateRequest(pool, request.headers.get('cookie'));
    if (!user) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401, headers: { 'Cache-Control': 'no-store' } },
      );
    }

    const response = NextResponse.json(
      { authenticated: true, user: { id: user.id, role: user.role } },
      { status: 200, headers: { 'Cache-Control': 'no-store' } },
    );
    response.headers.set('X-Auth-User', String(user.id));
    response.headers.set('X-Auth-Role', String(user.role));
    return response;
  } catch {
    return NextResponse.json(
      { error: 'Authentication check failed' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  } finally {
    await pool.end();
  }
}
