# Unified LeadPulse and Campaigns Authentication

## Binding product requirement

LeadPulse and the Listmonk-backed Campaigns portal use one LeadPulse identity and one login experience. Navigation between `/main` and `/campaigns` must not require a second username/password prompt.

Technical Specification v2.2 section 6.3 defines a central authentication gateway, a shared parent-domain HttpOnly/Secure cookie and Nginx `auth_request` validation.

## Required behavior

- LeadPulse owns identities, password hashes, roles, session issuance, expiry and revocation in the single approved application database.
- Session cookie: HttpOnly, Secure in production, SameSite=Lax, Path=/, parent-domain scoped to `.leadpulse.uk`.
- Nginx validates the session with the central auth endpoint before proxying protected Campaigns requests.
- No independent user/password authority for Campaigns.
- Listmonk API credential is server-to-server only.
- No separate Listmonk PostgreSQL database. Prove schema/migration compatibility with the single approved database before changes.

## OIDC integration

Listmonk supports OIDC SSO, auto-creation from SSO and role mapping. Its documentation requires registering the exact redirect URL displayed in Settings → Security → OIDC, including any configured root path. RP-initiated logout is disabled by default.

Proposed provider architecture and security controls are recorded in [ADR-001](ADR_001_OIDC_PROVIDER.md).

- LeadPulse remains the authoritative identity provider.
- Implement a standards-compliant OIDC provider. Existing LeadPulse HS256 browser session JWTs are not OIDC ID tokens.
- Proposed library: maintained `oidc-provider` v9 line, exact version to be pinned and security-reviewed before implementation.
- Listmonk is the OIDC relying party. Its auto-created account is a downstream authorization/profile record, not an independent credential authority.
- Use Authorization Code + PKCE S256, exact redirect URI allow-listing, confidential client authentication and minimal claims.
- Map roles to least privilege. Never map operator/readonly to Super Admin.
- Persist provider grants and one-time authorization state in the same approved PostgreSQL database; no in-memory production adapter.
- Keep Listmonk API credentials separate.

## Compatibility acceptance gate — not verified

1. One LeadPulse login permits Campaigns access without a second password prompt.
2. Existing users map to correct least-privilege roles.
3. New SSO users receive only the intended role.
4. Logout, expiry, deactivation and revocation behavior is tested.
5. Direct Listmonk upstream access is blocked.
6. OIDC discovery, issuer, audience, signature, state, nonce, PKCE and code replay checks pass.
7. `/campaigns` assets, APIs, redirects and OIDC callback work under the exact configured root path.
8. Listmonk schema/migrations coexist with the single approved database and existing ownership/grants.

If OIDC or single-database compatibility fails, stop and present options to the CTO. Do not inject a static administrator credential or introduce a second password database.

## Current implementation status (2026-12-28)

- LeadPulse central users and DB-backed sessions: implemented on PR #3; CI passed, review pending.
- Parent-domain cookie: implemented on PR #3; proxy integration verification pending.
- PostgreSQL account lockout: implemented and integration-tested on ephemeral PostgreSQL 17 CI.
- OIDC provider: proposed in ADR-001; not implemented.
- Nginx `auth_request`: not implemented.
- Listmonk session/RBAC compatibility: not verified.
- `/campaigns` path proxy: not verified.
- Single-database Listmonk compatibility: not verified.

No production migration, Nginx change, Listmonk configuration change or deployment is authorized by this branch.
