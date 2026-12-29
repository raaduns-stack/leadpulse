-- Gate 2 worker lifecycle and operational telemetry.
CREATE TABLE IF NOT EXISTS discovery_worker_runs (
  worker_id TEXT PRIMARY KEY CHECK (length(worker_id) BETWEEN 1 AND 100),
  status TEXT NOT NULL DEFAULT 'stopped' CHECK (status IN ('running','stopped','error')),
  started_at TIMESTAMPTZ,
  last_heartbeat_at TIMESTAMPTZ,
  last_batch_at TIMESTAMPTZ,
  last_batch_claimed INTEGER NOT NULL DEFAULT 0,
  total_processed BIGINT NOT NULL DEFAULT 0,
  total_suppressed BIGINT NOT NULL DEFAULT 0,
  total_failed BIGINT NOT NULL DEFAULT 0,
  total_expired_reaped BIGINT NOT NULL DEFAULT 0,
  last_error TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_discovery_worker_runs_heartbeat
  ON discovery_worker_runs (last_heartbeat_at DESC);
