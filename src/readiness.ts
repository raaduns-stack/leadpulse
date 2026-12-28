import type { Pool } from 'pg';
type ReadinessQueryResult = { rows: Array<Record<string, unknown>> };
type ReadinessQueryable = { query: (text: string) => Promise<ReadinessQueryResult> };
/** Readiness requires the schema created by migrations 002 and 003. */
export async function isDatabaseReady(pool: Pick<Pool, 'query'> | ReadinessQueryable): Promise<boolean> {
  const result = await pool.query(
    `SELECT to_regclass('public.users') IS NOT NULL AS users,
            to_regclass('public.user_sessions') IS NOT NULL AS user_sessions,
            to_regclass('public.login_attempt_limits') IS NOT NULL AS login_attempt_limits`,
  );
  const state = result.rows[0];
  return Boolean(state && state.users === true && state.user_sessions === true && state.login_attempt_limits === true);
}
