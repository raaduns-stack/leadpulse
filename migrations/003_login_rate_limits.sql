-- Persistent per-account login throttling. Applied only through the reviewed migration runner.
CREATE TABLE IF NOT EXISTS login_attempt_limits (
  email VARCHAR(255) PRIMARY KEY,
  failed_attempts INTEGER NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  window_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  locked_until TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_login_attempt_limits_updated
  ON login_attempt_limits(updated_at);
