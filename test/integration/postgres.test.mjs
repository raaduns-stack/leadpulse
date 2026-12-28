import test from 'node:test';
import assert from 'node:assert/strict';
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
