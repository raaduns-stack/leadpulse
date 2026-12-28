-- LeadPulse v2.2 — first admin-managed runtime settings slice.
-- Credentials remain encrypted with the existing MASTER_ENCRYPTION_KEY.
CREATE TABLE IF NOT EXISTS system_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  llm_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  llm_base_url TEXT,
  llm_model_id TEXT,
  llm_api_key_enc TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO system_settings (id) VALUES (1)
ON CONFLICT (id) DO NOTHING;
