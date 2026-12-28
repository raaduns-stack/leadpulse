import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import pg from 'pg';
import { encryptSecret } from '../../src/security.ts';
import { indexSourceRecordIds } from '../../src/sourceIndexer.ts';

const { Pool } = pg;

test('source ID indexer reads bounded keyset pages and writes only the local claim ledger', async () => {
  assert.ok(process.env.DATABASE_URL, 'CI DATABASE_URL must point to disposable PostgreSQL only');
  process.env.MASTER_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
  const url = new URL(process.env.DATABASE_URL);
  const schema = `source_fixture_${randomUUID().replaceAll('-', '')}`;
  const ids = Array.from({ length: 3 }, (_, index) => (BigInt(Date.now()) * 100000n + BigInt(index + 1)).toString());
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
  try {
    for (const file of ['004_admin_settings_llm.sql', '005_source_connector_dual_engine.sql', '006_gate2_record_discovery.sql']) {
      await pool.query(await readFile(resolve(process.cwd(), 'migrations', file), 'utf8'));
    }
    await pool.query(`CREATE SCHEMA "${schema}"`);
    await pool.query(`CREATE TABLE "${schema}".clients (id BIGINT PRIMARY KEY)`);
    for (const id of ids) await pool.query(`INSERT INTO "${schema}".clients (id) VALUES ($1)`, [id]);

    await pool.query('INSERT INTO system_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING');
    await pool.query(
      `UPDATE system_settings
          SET source_db_engine = 'postgres',
              source_db_host = $1,
              source_db_port = $2,
              source_db_name = $3,
              source_db_schema = $4,
              source_db_table = 'clients',
              source_db_user = $5,
              source_db_pass_enc = $6,
              source_db_ssl = FALSE,
              source_field_mapping = '{"id":"id"}'::jsonb
        WHERE id = 1`,
      [url.hostname, Number(url.port || 5432), decodeURIComponent(url.pathname.slice(1)),
       schema, decodeURIComponent(url.username), encryptSecret(decodeURIComponent(url.password))],
    );

    const first = await indexSourceRecordIds(pool, null, 2);
    assert.equal(first.imported, 2);
    assert.equal(first.duplicates, 0);
    assert.equal(first.nextCursor, ids[1]);
    assert.equal(first.complete, false);

    const second = await indexSourceRecordIds(pool, first.nextCursor, 2);
    assert.equal(second.imported, 1);
    assert.equal(second.duplicates, 0);
    assert.equal(second.nextCursor, ids[2]);
    assert.equal(second.complete, true);

    const replay = await indexSourceRecordIds(pool, null, 2);
    assert.equal(replay.imported, 0);
    assert.equal(replay.duplicates, 2);

    const local = await pool.query(
      'SELECT client_record_id::text FROM client_record_claims WHERE client_record_id = ANY($1::bigint[]) ORDER BY client_record_id',
      [ids],
    );
    assert.deepEqual(local.rows.map(row => row.client_record_id), ids);

    const source = await pool.query(`SELECT id::text FROM "${schema}".clients ORDER BY id`);
    assert.deepEqual(source.rows.map(row => row.id), ids);
  } finally {
    await pool.query('DELETE FROM client_record_claims WHERE client_record_id = ANY($1::bigint[])', [ids]).catch(() => undefined);
    await pool.query(
      `UPDATE system_settings SET source_db_host = NULL, source_db_name = NULL, source_db_schema = NULL,
              source_db_user = NULL, source_db_pass_enc = NULL, source_field_mapping = '{}'::jsonb
        WHERE id = 1`,
    ).catch(() => undefined);
    await pool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => undefined);
    await pool.end();
  }
});
