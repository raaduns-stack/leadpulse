-- Gate 5: independent Listmonk subscriber sync ledgers and daily quotas.
-- Keep the internal client country field available on clean installs and legacy schemas.
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS country TEXT;
CREATE TABLE IF NOT EXISTS listmonk_local_syncs (
  id BIGSERIAL PRIMARY KEY,
  lead_id BIGINT NOT NULL UNIQUE REFERENCES extracted_emails(id) ON DELETE CASCADE,
  idempotency_key VARCHAR(128) NOT NULL UNIQUE,
  status VARCHAR(16) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','processing','synced','failed','suppressed','skipped','dead_letter')),
  listmonk_subscriber_id BIGINT,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts INTEGER NOT NULL DEFAULT 5 CHECK (max_attempts BETWEEN 1 AND 20),
  lease_expires_at TIMESTAMPTZ,
  next_attempt_at TIMESTAMPTZ,
  last_error TEXT,
  synced_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK ((status = 'processing') = (lease_expires_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_listmonk_local_sync_retry
  ON listmonk_local_syncs(status,next_attempt_at,lead_id)
  WHERE status IN ('pending','failed','processing');

CREATE TABLE IF NOT EXISTS listmonk_remote_syncs (
  id BIGSERIAL PRIMARY KEY,
  source_record_id TEXT NOT NULL UNIQUE,
  idempotency_key VARCHAR(128) NOT NULL UNIQUE,
  status VARCHAR(16) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','processing','synced','failed','suppressed','skipped','dead_letter')),
  listmonk_subscriber_id BIGINT,
  country TEXT,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts INTEGER NOT NULL DEFAULT 5 CHECK (max_attempts BETWEEN 1 AND 20),
  lease_expires_at TIMESTAMPTZ,
  next_attempt_at TIMESTAMPTZ,
  last_error TEXT,
  synced_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK ((status = 'processing') = (lease_expires_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_listmonk_remote_sync_retry
  ON listmonk_remote_syncs(status,next_attempt_at,source_record_id)
  WHERE status IN ('pending','failed','processing');

CREATE TABLE IF NOT EXISTS listmonk_sync_worker_state (
  worker_name VARCHAR(32) PRIMARY KEY CHECK (worker_name IN ('remote','local')),
  last_source_record_id TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO listmonk_sync_worker_state(worker_name) VALUES ('remote')
ON CONFLICT(worker_name) DO NOTHING;

CREATE TABLE IF NOT EXISTS listmonk_sync_daily_usage (
  source VARCHAR(16) NOT NULL CHECK (source IN ('remote','local')),
  usage_date DATE NOT NULL DEFAULT CURRENT_DATE,
  records_synced INTEGER NOT NULL DEFAULT 0 CHECK (records_synced >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY(source,usage_date)
);
