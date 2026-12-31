import { hostname } from 'node:os';
import { resolve } from 'node:path';
import type { Pool } from 'pg';
import { createDatabasePool } from '../db.ts';
import { reapExpiredDiscoveryLeases, claimDiscoveryRecords } from '../sourceIndexer.ts';
import { runRecordDiscovery } from '../discovery/serper.ts';

type DiscoverySettings = { discovery_enabled: boolean; discovery_claim_batch_size: number; discovery_lease_seconds: number };

export async function runDiscoveryWorkerTick(pool: Pool, workerId: string): Promise<{ enabled: boolean; claimed: number; processed: number }> {
  const settingsResult = await pool.query<DiscoverySettings>(
    'SELECT discovery_enabled, discovery_claim_batch_size, discovery_lease_seconds FROM system_settings WHERE id=1',
  );
  const settings = settingsResult.rows[0];
  if (!settings?.discovery_enabled) return { enabled: false, claimed: 0, processed: 0 };

  const leaseSeconds = Math.max(30, Math.min(3600, Number(settings.discovery_lease_seconds) || 300));
  const batchSize = Math.max(1, Math.min(500, Number(settings.discovery_claim_batch_size) || 25));
  await reapExpiredDiscoveryLeases(pool, 500);
  const claims = await claimDiscoveryRecords(pool, workerId, batchSize, leaseSeconds);
  if (!claims.length) return { enabled: true, claimed: 0, processed: 0 };

  const result = await runRecordDiscovery(pool, claims.map((claim) => claim.clientRecordId), workerId, leaseSeconds);
  return { enabled: true, claimed: claims.length, processed: result.processed };
}

export async function runDiscoveryWorker(pool: Pool, options: { pollMs?: number; workerId?: string; signal?: AbortSignal } = {}): Promise<void> {
  const workerId = options.workerId ?? `discovery-${hostname()}-${process.pid}`;
  const pollMs = Math.max(1000, Math.min(60_000, options.pollMs ?? 5000));
  while (!options.signal?.aborted) {
    try {
      const result = await runDiscoveryWorkerTick(pool, workerId);
      if (result.claimed) process.stdout.write(`Discovery worker processed ${result.processed} of ${result.claimed} claimed records.\n`);
    } catch (error) {
      process.stderr.write(`Discovery worker iteration failed: ${error instanceof Error ? error.message.slice(0, 200) : 'unknown error'}\n`);
    }
    if (!options.signal?.aborted) await new Promise<void>((resolve) => setTimeout(resolve, pollMs));
  }
}

async function main(): Promise<void> {
  if (process.env.DISCOVERY_WORKER_ENABLED !== 'true') {
    process.stdout.write('Discovery worker disabled; set DISCOVERY_WORKER_ENABLED=true to start it.\n');
    return;
  }
  const pool = createDatabasePool();
  const controller = new AbortController();
  const shutdown = () => controller.abort();
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  try {
    await runDiscoveryWorker(pool, { signal: controller.signal });
  } finally {
    process.off('SIGINT', shutdown);
    process.off('SIGTERM', shutdown);
    await pool.end();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve('src/workers/discovery-worker.ts')) {
  main().catch((error) => {
    process.stderr.write(`Discovery worker startup failed: ${error instanceof Error ? error.message : 'unknown error'}\n`);
    process.exitCode = 1;
  });
}
