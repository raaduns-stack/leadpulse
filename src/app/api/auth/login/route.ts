import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { createDatabasePool } from '../../../../db.js';
import { sessionCookie, signSession, verifyPassword } from '../../../../security.js';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  let body: { email?: unknown; password?: unknown };
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Invalid credentials' }, { status: 401 }); }
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!email || !password || email.length > 255 || password.length > 1024) {
    return NextResponse.json({ error: 'Invalid credentials' }, { status: 401 });
  }
  const pool = createDatabasePool();
  try {
    const result = await pool.query(
      'SELECT id, email, password_hash, role FROM users WHERE email = $1 AND is_active = TRUE',
      [email],
    );
    const user = result.rows[0];
    if (!user || !(await verifyPassword(password, user.password_hash))) {
      return NextResponse.json({ error: 'Invalid credentials' }, { status: 401 });
    }
    const sessionId = randomUUID();
    const expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000);
    await pool.query(
      'INSERT INTO user_sessions (id, user_id, expires_at, ip_address, user_agent) VALUES ($1, $2, $3, $4, $5)',
      [sessionId, user.id, expiresAt, request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null, request.headers.get('user-agent')],
    );
    const token = signSession(String(user.id), sessionId, user.role);
    const response = NextResponse.json({ user: { id: String(user.id), email: user.email, role: user.role } });
    response.headers.append('Set-Cookie', sessionCookie(token));
    response.headers.set('Cache-Control', 'no-store');
    return response;
  } catch {
    return NextResponse.json({ error: 'Authentication service unavailable' }, { status: 503 });
  } finally {
    await pool.end();
  }
}
