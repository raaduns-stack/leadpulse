import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { clearLoginFailures, getLoginLockout, recordFailedLogin } from '../../src/loginRateLimit.ts';

const { Pool } = pg;

test('temporary PostgreSQL service accepts queries', async () => {
  assert.ok(process.env.DATABASE_URL, 'CI DATABASE_URL must point to the disposable PostgreSQL service');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1, connectionTimeoutMillis: 5000 });
  try {
    const result = await pool.query('SELECT current_database() AS database_name, 1 AS ok');
    assert.equal(Number(result.rows[0].ok), 1);
    assert.equal(result.rows[0].database_name, 'leadpulse_ci');
  } finally {
    await pool.end();
  }
});

test('auth and login throttling migrations create central auth tables', async () => {
  assert.ok(process.env.DATABASE_URL, 'CI DATABASE_URL must point to the disposable PostgreSQL service');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1, connectionTimeoutMillis: 5000 });
  try {
    const result = await pool.query(
      `SELECT
         to_regclass('public.users') IS NOT NULL AS users_exists,
         to_regclass('public.user_sessions') IS NOT NULL AS sessions_exists,
         to_regclass('public.login_attempt_limits') IS NOT NULL AS login_limits_exists,
         EXISTS (
           SELECT 1 FROM public.schema_migrations
            WHERE migration_name = ANY($1::text[])
         ) AS migration_recorded`,
      [['002_auth_and_sessions.sql', '003_login_rate_limits.sql']],
    );
    const tables = result.rows[0];
    assert.equal(tables.users_exists, true);
    assert.equal(tables.sessions_exists, true);
    assert.equal(tables.login_limits_exists, true);
    const recorded = await pool.query(
      'SELECT migration_name FROM public.schema_migrations WHERE migration_name = ANY($1::text[]) ORDER BY migration_name',
      [['002_auth_and_sessions.sql', '003_login_rate_limits.sql']],
    );
    assert.deepEqual(recorded.rows.map(row => row.migration_name), [
      '002_auth_and_sessions.sql',
      '003_login_rate_limits.sql',
    ]);
  } finally {
    await pool.end();
  }
});

test('five concurrent failed logins trigger a persistent 15-minute account lock', async () => {
  assert.ok(process.env.DATABASE_URL, 'CI DATABASE_URL must point to the disposable PostgreSQL service');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 8, connectionTimeoutMillis: 5000 });
  const email = `ci-rate-limit-${randomUUID()}@example.invalid`;
  try {
    const results = await Promise.all(Array.from({ length: 5 }, () => recordFailedLogin(pool, email)));
    assert.equal(results.filter(result => result.locked).length, 1);
    assert.ok(await getLoginLockout(pool, email) > 0);
    await clearLoginFailures(pool, email);
    assert.equal(await getLoginLockout(pool, email), 0);
  } finally {
    await pool.query('DELETE FROM login_attempt_limits WHERE email = $1', [email]).catch(() => undefined);
    await pool.end();
  }
});

test('concurrent first-admin setup permits exactly one administrator', async () => {
  assert.ok(process.env.DATABASE_URL, 'CI DATABASE_URL must point to the disposable PostgreSQL service');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 4, connectionTimeoutMillis: 5000 });
  const suffix = randomUUID();
  const emails = [`ci-first-admin-a-${suffix}@example.invalid`, `ci-first-admin-b-${suffix}@example.invalid`];
  async function attemptSetup(email) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT pg_advisory_xact_lock(hashtext('leadpulse:first-admin-setup'))");
      const existing = await client.query('SELECT EXISTS (SELECT 1 FROM users) AS initialized');
      if (existing.rows[0].initialized) {
        await client.query('ROLLBACK');
        return false;
      }
      await client.query(
        "INSERT INTO users (email, password_hash, full_name, role) VALUES ($1, 'ci-only-hash', NULL, 'admin')",
        [email],
      );
      await client.query('COMMIT');
      return true;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }
  try {
    const outcomes = await Promise.all(emails.map(email => attemptSetup(email)));
    assert.equal(outcomes.filter(Boolean).length, 1);
    const result = await pool.query('SELECT email, role FROM users WHERE email = ANY($1::varchar[])', [emails]);
    assert.equal(result.rowCount, 1);
    assert.equal(result.rows[0].role, 'admin');
  } finally {
    await pool.query('DELETE FROM users WHERE email = ANY($1::varchar[])', [emails]).catch(() => undefined);
    await pool.end();
  }
});

test('database-backed authentication rejects revoked and expired sessions', async () => {
  assert.ok(process.env.DATABASE_URL, 'CI DATABASE_URL must point to the disposable PostgreSQL service');
  process.env.MASTER_ENCRYPTION_KEY = Buffer.alloc(32, 9).toString('base64');
  const { authenticateRequest } = await import('../../src/auth.ts');
  const { sessionCookie, signSession } = await import('../../src/security.ts');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2, connectionTimeoutMillis: 5000 });
  const suffix = randomUUID();
  const email = `ci-session-${suffix}@example.invalid`;
  const sessionIds = [randomUUID(), randomUUID(), randomUUID()];
  let userId;
  try {
    const user = await pool.query(
      "INSERT INTO users (email, password_hash, role) VALUES ($1, 'ci-only-hash', 'admin') RETURNING id",
      [email],
    );
    userId = user.rows[0].id;
    await pool.query(
      `INSERT INTO user_sessions (id, user_id, expires_at, revoked)
       VALUES ($1, $4, NOW() + INTERVAL '1 hour', FALSE),
              ($2, $4, NOW() + INTERVAL '1 hour', TRUE),
              ($3, $4, NOW() - INTERVAL '1 minute', FALSE)`,
      [...sessionIds, userId],
    );

    const validToken = signSession(String(userId), sessionIds[0], 'readonly');
    const revokedToken = signSession(String(userId), sessionIds[1], 'admin');
    const expiredToken = signSession(String(userId), sessionIds[2], 'admin');
    assert.deepEqual(
      await authenticateRequest(pool, sessionCookie(validToken)),
      { id: String(userId), email, role: 'admin' },
      'database role is authoritative over the JWT role claim',
    );
    assert.equal(await authenticateRequest(pool, sessionCookie(revokedToken)), null);
    assert.equal(await authenticateRequest(pool, sessionCookie(expiredToken)), null);
    assert.equal(await authenticateRequest(pool, null), null);
  } finally {
    if (userId !== undefined) await pool.query('DELETE FROM users WHERE id = $1', [userId]).catch(() => undefined);
    await pool.end();
  }
});
