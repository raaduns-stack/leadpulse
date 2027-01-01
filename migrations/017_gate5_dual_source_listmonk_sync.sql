-- Gate 5: independent, source-aware Listmonk subscriber sync workers.
ALTER TABLE system_settings
  ADD COLUMN IF NOT EXISTS listmonk_remote_daily_limit INTEGER NOT NULL DEFAULT 1000 CHECK (listmonk_remote_daily_limit >= 0),
  ADD COLUMN IF NOT EXISTS listmonk_local_daily_limit INTEGER NOT NULL DEFAULT 2500 CHECK (listmonk_local_daily_limit >= 0),
  ADD COLUMN IF NOT EXISTS listmonk_sync_batch_size INTEGER NOT NULL DEFAULT 100 CHECK (listmonk_sync_batch_size BETWEEN 1 AND 1000);

CREATE TABLE IF NOT EXISTS listmonk_source_syncs (
  id BIGSERIAL PRIMARY KEY,
  source VARCHAR(32) NOT NULL CHECK (source IN ('remote_mariadb','local_leadpulse')),
  source_record_id TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  email VARCHAR(320),
  status VARCHAR(16) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','processing','synced','failed','suppressed','skipped','dead_letter')),
  listmonk_subscriber_id BIGINT,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts INTEGER NOT NULL DEFAULT 8 CHECK (max_attempts > 0),
  next_attempt_at TIMESTAMPTZ,
  lease_expires_at TIMESTAMPTZ,
  last_error TEXT,
  synced_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(source, source_record_id),
  CHECK ((status = 'processing') = (lease_expires_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_listmonk_source_syncs_work
  ON listmonk_source_syncs(source, status, next_attempt_at, id)
  WHERE status IN ('pending','failed');
CREATE INDEX IF NOT EXISTS idx_listmonk_source_syncs_daily
  ON listmonk_source_syncs(source, synced_at)
  WHERE status = 'synced';

CREATE TABLE IF NOT EXISTS listmonk_source_cursors (
  source VARCHAR(32) PRIMARY KEY CHECK (source = 'remote_mariadb'),
  last_source_record_id TEXT NOT NULL DEFAULT '0',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO listmonk_source_cursors(source,last_source_record_id)
VALUES ('remote_mariadb','0') ON CONFLICT (source) DO NOTHING;
