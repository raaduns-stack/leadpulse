import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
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
    for (const file of ['002_auth_and_sessions.sql', '003_login_rate_limits.sql']) {
      const migration = await readFile(resolve(process.cwd(), 'migrations', file), 'utf8');
      await pool.query(migration);
    }
    const result = await pool.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('users', 'user_sessions', 'login_attempt_limits') ORDER BY table_name",
    );
    assert.deepEqual(result.rows.map(row => row.table_name), ['login_attempt_limits', 'user_sessions', 'users']);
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
