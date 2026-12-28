import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import pg from 'pg';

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

test('auth migration creates central user and revocable session tables', async () => {
  assert.ok(process.env.DATABASE_URL, 'CI DATABASE_URL must point to the disposable PostgreSQL service');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1, connectionTimeoutMillis: 5000 });
  try {
    const migration = await readFile(resolve(process.cwd(), 'migrations/002_auth_and_sessions.sql'), 'utf8');
    await pool.query(migration);
    const result = await pool.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('users', 'user_sessions') ORDER BY table_name",
    );
    assert.deepEqual(result.rows.map(row => row.table_name), ['user_sessions', 'users']);
  } finally {
    await pool.end();
  }
});
