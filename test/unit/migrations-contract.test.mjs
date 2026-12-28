import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migration = (name) => readFile(new URL(`../../migrations/${name}`, import.meta.url), 'utf8');

test('002 defines users and DB-backed sessions', async () => {
  const sql = await migration('002_auth_and_sessions.sql');
  assert.match(sql, /CREATE TABLE IF NOT EXISTS users/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS user_sessions/i);
  assert.match(sql, /REFERENCES users\(id\) ON DELETE CASCADE/i);
  assert.match(sql, /CREATE INDEX IF NOT EXISTS idx_user_sessions_user_expiry/i);
  assert.match(sql, /revoked BOOLEAN NOT NULL DEFAULT FALSE/i);
});

test('003 defines persistent login throttling and index', async () => {
  const sql = await migration('003_login_rate_limits.sql');
  assert.match(sql, /CREATE TABLE IF NOT EXISTS login_attempt_limits/i);
  assert.match(sql, /failed_attempts INTEGER NOT NULL DEFAULT 0 CHECK \(failed_attempts >= 0\)/i);
  assert.match(sql, /CREATE INDEX IF NOT EXISTS idx_login_attempt_limits_updated/i);
});

test('application migrations do not provision databases, roles or grants', async () => {
  const sql = (await migration('002_auth_and_sessions.sql')) + '\n' + (await migration('003_login_rate_limits.sql'));
  assert.doesNotMatch(sql, /\bCREATE\s+(DATABASE|ROLE|USER)\b/i);
  assert.doesNotMatch(sql, /\bGRANT\b/i);
});
