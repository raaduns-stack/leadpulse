import type { Pool } from 'pg';

export const LOGIN_FAILURE_LIMIT = 5;
export const LOGIN_WINDOW_SECONDS = 15 * 60;

export async function getLoginLockout(pool: Pool, email: string): Promise<number> {
  const result = await pool.query(
    `SELECT GREATEST(0, CEIL(EXTRACT(EPOCH FROM (locked_until - NOW()))))::integer AS retry_after
       FROM login_attempt_limits
      WHERE email = $1 AND locked_until > NOW()`,
    [email],
  );
  return result.rowCount ? Number(result.rows[0].retry_after) : 0;
}

export async function recordFailedLogin(pool: Pool, email: string): Promise<{ locked: boolean; retryAfter: number }> {
  const result = await pool.query(
    `INSERT INTO login_attempt_limits (email, failed_attempts, window_started_at, locked_until, updated_at)
     VALUES ($1, 1, NOW(), NULL, NOW())
     ON CONFLICT (email) DO UPDATE SET
       failed_attempts = CASE
         WHEN login_attempt_limits.window_started_at <= NOW() - INTERVAL '15 minutes' THEN 1
         ELSE login_attempt_limits.failed_attempts + 1
       END,
       window_started_at = CASE
         WHEN login_attempt_limits.window_started_at <= NOW() - INTERVAL '15 minutes' THEN NOW()
         ELSE login_attempt_limits.window_started_at
       END,
       locked_until = CASE
         WHEN CASE
           WHEN login_attempt_limits.window_started_at <= NOW() - INTERVAL '15 minutes' THEN 1
           ELSE login_attempt_limits.failed_attempts + 1
         END >= $2 THEN NOW() + INTERVAL '15 minutes'
         ELSE NULL
       END,
       updated_at = NOW()
     RETURNING failed_attempts, locked_until`,
    [email, LOGIN_FAILURE_LIMIT],
  );
  const row = result.rows[0];
  const retryAfter = row.locked_until
    ? Math.max(1, Math.ceil((new Date(row.locked_until).getTime() - Date.now()) / 1000))
    : 0;
  return { locked: Number(row.failed_attempts) >= LOGIN_FAILURE_LIMIT && retryAfter > 0, retryAfter };
}

export async function clearLoginFailures(pool: Pool, email: string): Promise<void> {
  await pool.query('DELETE FROM login_attempt_limits WHERE email = $1', [email]);
}
