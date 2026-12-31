-- Optional admin-supplied Serper charge per request, in the configured spend-cap currency.
-- A positive spend cap fails closed while this value is zero.
ALTER TABLE system_settings
  ADD COLUMN IF NOT EXISTS serper_cost_per_request NUMERIC(12,6) NOT NULL DEFAULT 0
  CHECK (serper_cost_per_request >= 0);
