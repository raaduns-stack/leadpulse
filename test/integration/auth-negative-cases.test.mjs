import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import pg from 'pg';

const { Pool } = pg;

test('authentication rejects inactive users and sessions bound to another user', async () => {
  assert.ok(process.env.DATABASE_URL, 'CI DATABASE_URL must point to disposable PostgreSQL only');
  // Deterministic test-only key; production secrets are never read or changed by this test.
  process.env.MASTER_ENCRYPTION_KEY ??= '01'.repeat(32);
  const { authenticateRequest } = await import('../../src/auth.ts');
  const { sessionCookie, signSession } = await import('../../src/security.ts');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2, connectionTimeoutMillis: 5000 });
  const suffix = randomUUID();
  const emails = [`ci-auth-a-${suffix}@example.invalid`, `ci-auth-b-${suffix}@example.invalid`];
  let ids = [];
  try {
    // This test owns its schema bootstrap; never depend on another test's execution order.
    for (const file of ['002_auth_and_sessions.sql', '003_login_rate_limits.sql']) {
      const migration = await readFile(resolve(process.cwd(), 'migrations', file), 'utf8');
      await pool.query(migration);
    }

    const inserted = await pool.query(
      "INSERT INTO users (email, password_hash, role) VALUES ($1, 'ci-only-hash', 'admin'), ($2, 'ci-only-hash', 'readonly') RETURNING id, email",
      emails,
    );
    ids = inserted.rows.map(row => row.id);
    const sessionId = randomUUID();
    await pool.query(
      "INSERT INTO user_sessions (id, user_id, expires_at, revoked) VALUES ($1, $2, NOW() + INTERVAL '1 hour', FALSE)",
      [sessionId, ids[0]],
    );

    const mismatchedToken = signSession(String(ids[1]), sessionId, 'admin');
    assert.equal(await authenticateRequest(pool, sessionCookie(mismatchedToken)), null,
      'session id cannot authenticate a different user id');

    await pool.query('UPDATE users SET is_active = FALSE WHERE id = $1', [ids[0]]);
    const inactiveToken = signSession(String(ids[0]), sessionId, 'admin');
    assert.equal(await authenticateRequest(pool, sessionCookie(inactiveToken)), null,
      'inactive users cannot authenticate even with a valid active session');
  } finally {
    if (ids.length) await pool.query('DELETE FROM users WHERE id = ANY($1::bigint[])', [ids]).catch(() => undefined);
    await pool.end();
  }
});
