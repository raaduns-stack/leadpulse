-- Provide the minimum internal clients relation required by migration 007.
-- Existing production databases already have this relation; this is a no-op there.
CREATE TABLE IF NOT EXISTS public.clients (
  id BIGSERIAL PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
