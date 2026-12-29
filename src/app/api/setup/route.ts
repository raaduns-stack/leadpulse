import { NextRequest, NextResponse } from 'next/server';
import { createDatabasePool } from '../../../db';
import { isSameOriginRequest } from '../../../csrf';
import { hashPassword } from '../../../security';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: { 'Cache-Control': 'no-store' } });
  let body: { email?: unknown; password?: unknown; fullName?: unknown };
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Invalid request' }, { status: 400 }); }
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const fullName = typeof body.fullName === 'string' ? body.fullName.trim().slice(0, 255) : null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 255 || password.length < 12 || password.length > 1024) {
    return NextResponse.json({ error: 'Provide a valid email and a password of at least 12 characters' }, { status: 400 });
  }

  let passwordHash: string;
  try { passwordHash = await hashPassword(password); }
  catch { return NextResponse.json({ error: 'Password does not meet security requirements' }, { status: 400 }); }

  let pool;
  let client;
  try {
    pool = createDatabasePool();
    client = await pool.connect();
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('leadpulse:first-admin-setup'))");
    const existing = await client.query('SELECT EXISTS (SELECT 1 FROM users) AS initialized');
    if (existing.rows[0].initialized) {
      await client.query('ROLLBACK');
      return NextResponse.json({ error: 'Initial setup is already locked' }, { status: 403 });
    }
    const inserted = await client.query(
      "INSERT INTO users (email, password_hash, full_name, role) VALUES ($1, $2, $3, 'admin') RETURNING id, email, role",
      [email, passwordHash, fullName],
    );
    await client.query('COMMIT');
    return NextResponse.json({ user: inserted.rows[0], setupComplete: true }, { status: 201 });
  } catch {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    return NextResponse.json({ error: 'Unable to complete initial setup' }, { status: 503 });
  } finally {
    client?.release();
    await pool?.end();
  }
}
