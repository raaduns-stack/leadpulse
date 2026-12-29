import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { createDatabasePool } from '../../../../db';
import { isSameOriginRequest } from '../../../../csrf';
import { clearLoginFailures, getLoginLockout, recordFailedLogin } from '../../../../loginRateLimit';
import { sessionCookie, signSession, verifyPassword } from '../../../../security';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: { 'Cache-Control': 'no-store' } });
  let body: { email?: unknown; password?: unknown };
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Invalid credentials' }, { status: 401 }); }
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!email || !password || email.length > 255 || password.length > 1024) {
    return NextResponse.json({ error: 'Invalid credentials' }, { status: 401 });
  }
  let pool;
  try {
    pool = createDatabasePool();
    const result = await pool.query(
      'SELECT id, email, password_hash, role FROM users WHERE email = $1 AND is_active = TRUE',
      [email],
    );
    const user = result.rows[0];
    if (!user) return NextResponse.json({ error: 'Invalid credentials' }, { status: 401 });

    const existingLock = await getLoginLockout(pool, email);
    if (existingLock > 0) {
      const response = NextResponse.json({ error: 'Too many failed attempts. Try again later.' }, { status: 429 });
      response.headers.set('Retry-After', String(existingLock));
      response.headers.set('Cache-Control', 'no-store');
      return response;
    }

    if (!(await verifyPassword(password, user.password_hash))) {
      const limit = await recordFailedLogin(pool, email);
      if (limit.locked) {
        const response = NextResponse.json({ error: 'Too many failed attempts. Try again later.' }, { status: 429 });
        response.headers.set('Retry-After', String(limit.retryAfter));
        response.headers.set('Cache-Control', 'no-store');
        return response;
      }
      return NextResponse.json({ error: 'Invalid credentials' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
    }

    await clearLoginFailures(pool, email);
    const sessionId = randomUUID();
    const expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000);
    await pool.query(
      'INSERT INTO user_sessions (id, user_id, expires_at, ip_address, user_agent) VALUES ($1, $2, $3, NULL, $4)',
      [sessionId, user.id, expiresAt, request.headers.get('user-agent')],
    );
    const token = signSession(String(user.id), sessionId, user.role);
    const response = NextResponse.json({ user: { id: String(user.id), email: user.email, role: user.role } });
    response.headers.append('Set-Cookie', sessionCookie(token));
    response.headers.set('Cache-Control', 'no-store');
    return response;
  } catch {
    return NextResponse.json({ error: 'Authentication service unavailable' }, { status: 503 });
  } finally {
    await pool?.end();
  }
}
