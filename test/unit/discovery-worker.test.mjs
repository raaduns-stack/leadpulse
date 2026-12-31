import test from 'node:test';
import assert from 'node:assert/strict';
import { runDiscoveryWorkerTick } from '../../src/workers/discovery-worker.ts';

test('discovery worker stays read-only while admin discovery is disabled', async () => {
  let calls = 0;
  const pool = { async query() { calls += 1; return { rows: [{ discovery_enabled: false, discovery_claim_batch_size: 25, discovery_lease_seconds: 300 }] }; } };
  const result = await runDiscoveryWorkerTick(pool, 'test-worker');
  assert.deepEqual(result, { enabled: false, claimed: 0, processed: 0 });
  assert.equal(calls, 1);
});
