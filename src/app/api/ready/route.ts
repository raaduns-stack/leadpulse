import { NextResponse } from 'next/server';
import { createDatabasePool } from '../../../db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const pool = createDatabasePool();
  try {
    await pool.query('SELECT 1');
    await pool.query('SELECT 1 FROM users LIMIT 1');
    await pool.query('SELECT 1 FROM user_sessions LIMIT 1');
    return NextResponse.json(
      { status: 'ready', db: 'ok', authSchema: 'ok' },
      { status: 200, headers: { 'Cache-Control': 'no-store' } },
    );
  } catch {
    return NextResponse.json(
      { status: 'not_ready', error: 'Database or auth schema check failed' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  } finally {
    await pool.end();
  }
}
