import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import pg from 'pg';

const { Pool } = pg;

test('admin settings migration creates one initialized LLM settings row', async () => {
  assert.ok(process.env.DATABASE_URL, 'CI DATABASE_URL must point to disposable PostgreSQL only');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1, connectionTimeoutMillis: 5000 });
  try {
    const migration = await readFile(resolve(process.cwd(), 'migrations', '004_admin_settings_llm.sql'), 'utf8');
    await pool.query(migration);
    const result = await pool.query(
      'SELECT id, llm_enabled, llm_base_url, llm_model_id, llm_api_key_enc FROM system_settings',
    );
    assert.equal(result.rowCount, 1);
    assert.equal(result.rows[0].id, 1);
    assert.equal(result.rows[0].llm_enabled, false);
    assert.equal(result.rows[0].llm_api_key_enc, null);
  } finally {
    await pool.end();
  }
});
