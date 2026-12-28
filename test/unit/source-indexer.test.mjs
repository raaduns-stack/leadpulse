import test from 'node:test';
import assert from 'node:assert/strict';
import { claimDiscoveryRecords, indexSourceRecordIds, reapExpiredDiscoveryLeases } from '../../src/sourceIndexer.ts';

test('source indexing rejects oversized batches before opening source connector', async () => {
  await assert.rejects(() => indexSourceRecordIds({} as never, null, 5001), /limit must be/);
});

test('claiming validates worker identity, batch size and lease duration', async () => {
  const pool = {} as never;
  await assert.rejects(() => claimDiscoveryRecords(pool, 'invalid worker id'), /workerId/);
  await assert.rejects(() => claimDiscoveryRecords(pool, 'worker-1', 501), /limit/);
  await assert.rejects(() => claimDiscoveryRecords(pool, 'worker-1', 25, 10), /leaseSeconds/);
});

test('lease reaper validates batch size', async () => {
  await assert.rejects(() => reapExpiredDiscoveryLeases({} as never, 5001), /limit/);
});
