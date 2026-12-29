-- Gate 2 operational discovery controls.
ALTER TABLE system_settings
  ADD COLUMN IF NOT EXISTS serper_cost_per_request_usd NUMERIC(10,4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS discovery_dry_run BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE serper_query_rules
  ADD COLUMN IF NOT EXISTS requests_today INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS usage_date DATE;
