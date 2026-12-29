import { createDatabasePool } from '../db';
import type { PoolClient } from 'pg';
import { processClaimedDiscoveryBatch } from '../discovery/engine';

const enabled = process.env.DISCOVERY_WORKER_ENABLED === 'true';
const sourceAccessEnabled = process.env.SOURCE_CONNECTOR_LIVE_ACCESS_ENABLED === 'true';
if (!enabled || !sourceAccessEnabled) {
  console.log('Discovery worker dormant; both DISCOVERY_WORKER_ENABLED and SOURCE_CONNECTOR_LIVE_ACCESS_ENABLED must be true.');
  process.exit(0);
}

const workerId = (process.env.DISCOVERY_WORKER_ID || `discovery-${process.pid}`).slice(0, 100);
const batchSize = Math.min(100, Math.max(1, Number(process.env.DISCOVERY_WORKER_BATCH_SIZE || 10)));
const intervalMs = Math.min(120_000, Math.max(5_000, Number(process.env.DISCOVERY_WORKER_INTERVAL_MS || 15_000)));
const pool = createDatabasePool();
let stopping = false;
let busy = false;
let timer: ReturnType<typeof setInterval> | undefined;
const lockState: { client: PoolClient | null } = { client: null };

async function updateStatus(status: 'running'|'stopped'|'error', patch: Record<string, unknown> = {}) {
  await pool.query(
    `INSERT INTO discovery_worker_runs (worker_id,status,started_at,last_heartbeat_at,updated_at)
     VALUES ($1,$2,CASE WHEN $2='running' THEN NOW() ELSE NULL END,NOW(),NOW())
     ON CONFLICT (worker_id) DO UPDATE SET status=$2,
       started_at=CASE WHEN $2='running' AND discovery_worker_runs.status<>'running' THEN NOW() ELSE discovery_worker_runs.started_at END,
       last_heartbeat_at=NOW(), updated_at=NOW(),
       last_batch_at=COALESCE($3::timestamptz,discovery_worker_runs.last_batch_at),
       last_batch_claimed=COALESCE($4::integer,discovery_worker_runs.last_batch_claimed),
       total_processed=discovery_worker_runs.total_processed+COALESCE($5::bigint,0),
       total_suppressed=discovery_worker_runs.total_suppressed+COALESCE($6::bigint,0),
       total_failed=discovery_worker_runs.total_failed+COALESCE($7::bigint,0),
       total_expired_reaped=discovery_worker_runs.total_expired_reaped+COALESCE($8::bigint,0),
       last_error=$9`,
    [workerId,status,patch.lastBatchAt ?? null,patch.claimed ?? null,patch.processed ?? 0,
      patch.suppressed ?? 0,patch.failed ?? 0,patch.expiredReaped ?? 0,patch.lastError ?? null],
  );
}

async function tick() {
  if (busy || stopping) return;
  busy = true;
  try {
    const state = await pool.query('SELECT discovery_enabled,discovery_dry_run FROM system_settings WHERE id=1');
    if (!state.rows[0]?.discovery_enabled || state.rows[0]?.discovery_dry_run) {
      await updateStatus('running', { lastError: null });
      return;
    }
    const result = await processClaimedDiscoveryBatch(pool,workerId,batchSize);
    await updateStatus('running',{...result,lastBatchAt:new Date().toISOString(),lastError:null});
  } catch (error) {
    const safeMessage = error instanceof Error ? error.message.slice(0,500) : 'Worker batch failed';
    await updateStatus('error',{lastError:safeMessage}).catch(()=>undefined);
    console.error('Discovery worker batch failed:',safeMessage);
  } finally { busy = false; }
}

async function shutdown() {
  if (stopping) return;
  stopping = true;
  if (timer) clearInterval(timer);
  await updateStatus('stopped').catch(()=>undefined);
  if (lockState.client) {
    await lockState.client.query('SELECT pg_advisory_unlock(781234,2)').catch(()=>undefined);
    lockState.client.release();
    lockState.client = null;
  }
  await pool.end();
}

async function main() {
  try {
    lockState.client = await pool.connect();
    const lock = await lockState.client.query('SELECT pg_try_advisory_lock(781234,2) AS acquired');
    if (!lock.rows[0]?.acquired) throw new Error('Another discovery worker already holds the singleton lock');
    await updateStatus('running');
    process.on('SIGINT',()=>{ void shutdown(); });
    process.on('SIGTERM',()=>{ void shutdown(); });
    await tick();
    timer = setInterval(()=>{ void tick(); },intervalMs);
    console.log(`Discovery worker started: ${workerId}; batch=${batchSize}; intervalMs=${intervalMs}`);
  } catch(error) {
    console.error(error instanceof Error ? error.message : 'Discovery worker failed to start');
    if(lockState.client) {
      await lockState.client.query('SELECT pg_advisory_unlock(781234,2)').catch(()=>undefined);
      lockState.client.release();
      lockState.client = null;
    }
    await pool.end();
    process.exitCode=1;
  }
}
void main();
