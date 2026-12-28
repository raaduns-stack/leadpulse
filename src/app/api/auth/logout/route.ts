import { NextRequest, NextResponse } from 'next/server';
import { createDatabasePool } from '../../../../db';
import { isSameOriginRequest } from '../../../../csrf';
import { clearSessionCookie, readSessionCookie, verifySession } from '../../../../security';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: { 'Cache-Control': 'no-store' } });
  const token = readSessionCookie(request.headers.get('cookie'));
  const claims = token ? verifySession(token) : null;
  if (claims) {
    let pool;
    try {
      pool = createDatabasePool();
      await pool.query('UPDATE user_sessions SET revoked = TRUE WHERE id = $1::uuid', [claims.sid]);
    } catch {
      return NextResponse.json({ error: 'Unable to end session' }, { status: 503 });
    } finally {
      await pool?.end();
    }
  }
  const response = NextResponse.json({ ok: true });
  response.headers.append('Set-Cookie', clearSessionCookie());
  response.headers.set('Cache-Control', 'no-store');
  return response;
}
