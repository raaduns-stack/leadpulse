import { NextResponse } from 'next/server';
import { createDatabasePool } from '../../../db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const pool = createDatabasePool();
  try {
    await pool.query('SELECT 1');
    const result = await pool.query<{
      users_exists: boolean;
      sessions_exists: boolean;
      login_limits_exists: boolean;
    }>(
      `SELECT
        to_regclass('public.users') IS NOT NULL AS users_exists,
        to_regclass('public.user_sessions') IS NOT NULL AS sessions_exists,
        to_regclass('public.login_attempt_limits') IS NOT NULL AS login_limits_exists`,
    );
    const tables = result.rows[0];
    const ready = Boolean(tables?.users_exists && tables?.sessions_exists && tables?.login_limits_exists);
    return NextResponse.json(
      { status: ready ? 'ready' : 'not_ready', checks: { db: 'ok', tables } },
      { status: ready ? 200 : 503, headers: { 'Cache-Control': 'no-store' } },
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
