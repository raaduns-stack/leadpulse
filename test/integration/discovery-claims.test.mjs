import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomInt } from 'node:crypto';
import pg from 'pg';
import { claimDiscoveryRecords, reapExpiredDiscoveryLeases } from '../../src/sourceIndexer.ts';

const { Pool } = pg;
async function applyGate2Migration(pool) {
  for (const file of ['004_admin_settings_llm.sql', '005_source_connector_dual_engine.sql', '006_gate2_record_discovery.sql', '007_gate2_discovery_workflows.sql']) {
    await pool.query(await readFile(resolve(process.cwd(), 'migrations', file), 'utf8'));
  }
}

test('Gate 2 migration is repeatable and creates local discovery tables', async () => {
  assert.ok(process.env.DATABASE_URL, 'CI DATABASE_URL must point to disposable PostgreSQL service');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  try {
    await applyGate2Migration(pool);
    await applyGate2Migration(pool);
    const result = await pool.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_name IN ('client_record_claims','seed_urls','suppression_list','keyword_campaigns','serper_query_rules') ORDER BY table_name",
    );
    assert.deepEqual(result.rows.map(row => row.table_name), [
      'client_record_claims', 'keyword_campaigns', 'seed_urls', 'serper_query_rules', 'suppression_list',
    ]);
  } finally { await pool.end(); }
});

test('concurrent Gate 2 claimers receive disjoint local leases and expired leases are requeued', async () => {
  assert.ok(process.env.DATABASE_URL, 'CI DATABASE_URL must point to disposable PostgreSQL service');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 8 });
  const ids = Array.from({ length: 12 }, (_, index) => BigInt(Date.now()) * 1000n + BigInt(randomInt(1, 100000)) + BigInt(index));
  try {
    await applyGate2Migration(pool);
    for (let i = 0; i < ids.length; i++) {
      await pool.query(
        "INSERT INTO client_record_claims (client_record_id, random_bucket) VALUES ($1, $2)",
        [ids[i].toString(), i % 1024],
      );
    }
    const [a, b] = await Promise.all([
      claimDiscoveryRecords(pool, 'ci-worker-a', 6, 60),
      claimDiscoveryRecords(pool, 'ci-worker-b', 6, 60),
    ]);
    const claimed = [...a, ...b].map(row => row.clientRecordId);
    assert.equal(claimed.length, 12);
    assert.equal(new Set(claimed).size, 12, 'SKIP LOCKED must prevent duplicate concurrent claims');

    await pool.query(
      "UPDATE client_record_claims SET lease_expires_at = NOW() - INTERVAL '1 second' WHERE client_record_id = ANY($1::bigint[])",
      [claimed],
    );
    const reaped = await reapExpiredDiscoveryLeases(pool, 20);
    assert.equal(reaped, 12);
    const state = await pool.query(
      "SELECT COUNT(*)::int AS count FROM client_record_claims WHERE client_record_id = ANY($1::bigint[]) AND status = 'unclaimed' AND lease_expires_at IS NULL",
      [claimed],
    );
    assert.equal(state.rows[0].count, 12);
  } finally {
    await pool.query('DELETE FROM client_record_claims WHERE client_record_id = ANY($1::bigint[])', [ids.map(String)]).catch(() => undefined);
    await pool.end();
  }
});
