-- Admin-managed read-only source connector. Operational secrets are AES-256-GCM envelopes.
ALTER TABLE system_settings
  ADD COLUMN IF NOT EXISTS source_db_engine VARCHAR(20) NOT NULL DEFAULT 'mysql',
  ADD COLUMN IF NOT EXISTS source_db_host VARCHAR(255),
  ADD COLUMN IF NOT EXISTS source_db_port INTEGER NOT NULL DEFAULT 3306,
  ADD COLUMN IF NOT EXISTS source_db_name VARCHAR(255),
  ADD COLUMN IF NOT EXISTS source_db_schema VARCHAR(255),
  ADD COLUMN IF NOT EXISTS source_db_table VARCHAR(255) NOT NULL DEFAULT 'clients',
  ADD COLUMN IF NOT EXISTS source_db_user VARCHAR(255),
  ADD COLUMN IF NOT EXISTS source_db_pass_enc TEXT,
  ADD COLUMN IF NOT EXISTS source_db_ssl BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS source_field_mapping JSONB NOT NULL DEFAULT '{}'::jsonb;
