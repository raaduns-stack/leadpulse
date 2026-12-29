import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { randomInt } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import mysql from 'mysql2/promise';
import { encryptSecret } from '../../src/security.ts';
import { indexSourceRecordIds } from '../../src/sourceIndexer.ts';

const { Pool } = pg;
const migrationFiles = ['004_admin_settings_llm.sql', '005_source_connector_dual_engine.sql', '006_gate2_record_discovery.sql'];

async function applyMigrations(pool) {
  for (const file of migrationFiles) await pool.query(await readFile(resolve(process.cwd(), 'migrations', file), 'utf8'));
}

test('source ID indexing reads bounded pages from PostgreSQL and MySQL fixtures', async () => {
  assert.ok(process.env.DATABASE_URL, 'CI DATABASE_URL must point to disposable PostgreSQL');
  assert.ok(process.env.MYSQL_HOST && process.env.MYSQL_DATABASE && process.env.MYSQL_USER && process.env.MYSQL_PASSWORD, 'CI MySQL fixture service is required');
  process.env.MASTER_ENCRYPTION_KEY ||= '0123456789abcdef0123456789abcdef';
  const appPool = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
  const mysqlConfig = {
    host: process.env.MYSQL_HOST, port: Number(process.env.MYSQL_PORT || 3306),
    database: process.env.MYSQL_DATABASE, user: process.env.MYSQL_USER, password: process.env.MYSQL_PASSWORD,
    ssl: { rejectUnauthorized: false },
  };
  const pgIds = [BigInt(Date.now()) * 10000n + BigInt(randomInt(1, 1000)), BigInt(Date.now()) * 10000n + BigInt(randomInt(1001, 2000))].map(String).sort();
  const myIds = [BigInt(Date.now()) * 20000n + BigInt(randomInt(1, 1000)), BigInt(Date.now()) * 20000n + BigInt(randomInt(1001, 2000))].map(String).sort();
  const sourceMysql = await mysql.createConnection(mysqlConfig);
  try {
    await applyMigrations(appPool);
    await appPool.query('CREATE TABLE IF NOT EXISTS public.gate2_source_fixture (id BIGINT PRIMARY KEY)');
    await appPool.query('DELETE FROM public.gate2_source_fixture WHERE id = ANY($1::bigint[])', [pgIds]);
    await appPool.query('INSERT INTO public.gate2_source_fixture (id) SELECT unnest($1::bigint[])', [pgIds]);
    await sourceMysql.query('CREATE TABLE IF NOT EXISTS gate2_source_fixture (id BIGINT PRIMARY KEY)');
    await sourceMysql.execute('DELETE FROM gate2_source_fixture WHERE id IN (?, ?)', myIds);
    await sourceMysql.execute('INSERT INTO gate2_source_fixture (id) VALUES (?), (?)', myIds);

    const engines = [
      { engine: 'postgres', host: '127.0.0.1', port: 5432, database: new URL(process.env.DATABASE_URL).pathname.slice(1), user: new URL(process.env.DATABASE_URL).username, password: decodeURIComponent(new URL(process.env.DATABASE_URL).password), schema: 'public', ids: pgIds },
      { engine: 'mysql', host: process.env.MYSQL_HOST, port: Number(process.env.MYSQL_PORT || 3306), database: process.env.MYSQL_DATABASE, user: process.env.MYSQL_USER, password: process.env.MYSQL_PASSWORD, schema: null, ids: myIds },
    ];

    for (const config of engines) {
      await appPool.query(
        `UPDATE system_settings SET source_db_engine=$1, source_db_host=$2, source_db_port=$3,
          source_db_name=$4, source_db_schema=$5, source_db_table='gate2_source_fixture',
          source_db_user=$6, source_db_pass_enc=$7, source_db_ssl=FALSE,
          source_field_mapping='{"id":"id"}'::jsonb WHERE id=1`,
        [config.engine, config.host, config.port, config.database, config.schema, config.user, encryptSecret(config.password)],
      );
      const first = await indexSourceRecordIds(appPool, null, 1);
      assert.equal(first.imported, 1, config.engine + ' first bounded page');
      assert.equal(first.complete, false, config.engine + ' reports remaining row');
      const second = await indexSourceRecordIds(appPool, first.nextCursor, 10);
      assert.equal(second.imported, 1, config.engine + ' second bounded page');
      assert.equal(second.complete, true, config.engine + ' completes final page');
      const duplicates = await indexSourceRecordIds(appPool, null, 10);
      assert.equal(duplicates.imported, 0, config.engine + ' is idempotent');
      assert.equal(duplicates.duplicates, 2, config.engine + ' identifies duplicates');
      await appPool.query('DELETE FROM client_record_claims WHERE client_record_id = ANY($1::bigint[])', [config.ids]);
    }
  } finally {
    await appPool.query('DELETE FROM public.gate2_source_fixture WHERE id = ANY($1::bigint[])', [pgIds]).catch(() => undefined);
    await sourceMysql.execute('DELETE FROM gate2_source_fixture WHERE id IN (?, ?)', myIds).catch(() => undefined);
    await sourceMysql.end();
    await appPool.end();
  }
});
