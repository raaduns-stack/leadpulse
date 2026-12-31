CREATE TABLE IF NOT EXISTS public.listmonk_oidc_codes (
  code_hash CHAR(64) PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  redirect_uri TEXT NOT NULL,
  nonce TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS listmonk_oidc_codes_expiry_idx ON public.listmonk_oidc_codes (expires_at);
