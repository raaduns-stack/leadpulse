import { NextResponse } from 'next/server';
import { getPool } from '@/db';

export async function GET() {
  try {
    const pool = getPool();
    const client = await pool.connect();
    try {
      await client.query('SELECT 1');
      const tablesResult = await client.query<{
        users_exists: boolean;
        user_sessions_exists: boolean;
        login_attempt_limits_exists: boolean;
      }>(`
        SELECT
          to_regclass('public.users') IS NOT NULL AS users_exists,
          to_regclass('public.user_sessions') IS NOT NULL AS user_sessions_exists,
          to_regclass('public.login_attempt_limits') IS NOT NULL AS login_attempt_limits_exists
      `);

      const row = tablesResult.rows[0];
      const ready = Boolean(
        row?.users_exists &&
          row?.user_sessions_exists &&
          row?.login_attempt_limits_exists
      );

      if (!ready) {
        return NextResponse.json(
          {
            status: 'not_ready',
            checks: {
              db: 'ok',
              tables: row,
            },
          },
          { status: 503 }
        );
      }

      return NextResponse.json({
        status: 'ready',
        checks: {
          db: 'ok',
          tables: row,
        },
      });
    } finally {
      client.release();
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Readiness check failed';
    return NextResponse.json(
      { status: 'error', error: message },
      { status: 503 }
    );
  }
}
