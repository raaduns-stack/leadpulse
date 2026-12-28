# Unified LeadPulse and Campaigns Authentication

## Binding requirements

Technical Specification v2.2 section 6.3 defines the unified authentication requirement:

- A central authentication gateway serves the LeadPulse applications.
- Successful login issues an HttpOnly, Secure JWT cookie scoped to the production parent domain.
- Nginx uses `auth_request` against the central authentication endpoint.
- Moving between LeadPulse and Campaigns must not require a second login.
- `MASTER_ENCRYPTION_KEY` is loaded from the bootstrap `.env` and used for AES-256-GCM credential/API-key encryption.
- On first run, `/setup` guides initial admin creation and permanently locks once the first admin exists.
- Ongoing admin user management belongs under `/settings/users`.

## Approved production URL and cookie contract

The CTO-approved Gate 1 routing contract is:

- LeadPulse: `https://leadspulse.uk`
- Listmonk Campaigns: `https://campaigns.leadspulse.uk`
- Shared session cookie domain: `.leadspulse.uk`
- Nginx is the sole public ingress and uses `auth_request` to validate protected Campaigns requests against LeadPulse authentication.

This subdomain contract explicitly supersedes the earlier same-domain `https://leadspulse.uk/campaigns` path-prefix baseline. Do not configure or document `/campaigns` as the production Listmonk route. The prior path-prefix compatibility requirement is no longer the routing acceptance target.

The parent-domain cookie scope is intentional: it permits the LeadPulse session cookie to be sent to both first-party subdomains. Cookie security attributes, session revocation, expiry, logout and fail-closed behavior still require end-to-end verification.

## Identity and Listmonk integration boundary

- LeadPulse is the identity/session authority.
- Campaigns must use the central authentication gateway and shared parent-domain session.
- Nginx must validate protected Campaigns requests through `auth_request`.
- Listmonk's API credential is a server-to-server integration secret, not an end-user login substitute.
- The exact Listmonk integration mechanism and session behavior must be verified against the pinned Listmonk release and source specification before enabling Campaigns.
- Do not assume OIDC, proxy credential injection, or another mechanism unless explicitly approved against the source documents.
- Verify Listmonk database/schema compatibility with the approved single-production-PostgreSQL-server topology before runtime changes.

## Compatibility and acceptance gate — not verified

1. One successful central LeadPulse login grants access to LeadPulse and Campaigns without a second login.
2. Nginx `auth_request` validates protected Campaigns requests.
3. Cookie scope and security attributes match the approved parent-domain contract.
4. Logout, expiry, deactivation and session revocation behavior are tested across both applications.
5. Direct access to a protected Listmonk upstream is blocked.
6. `campaigns.leadspulse.uk` serves Listmonk assets, APIs and redirects correctly for the exact pinned release.
7. Listmonk schema/migrations are compatible with the approved PostgreSQL topology and existing ownership/grants.
8. No second end-user password authority is introduced.

If the documented requirements cannot be met by the pinned Listmonk release, stop and present evidence-backed options to the CTO. Do not invent a replacement authentication architecture.

## Current implementation status (2026-12-28)

- LeadPulse central users and DB-backed sessions: implemented on PR #3; CI passed, review pending.
- Parent-domain cookie: implemented; application cookie scope is `.leadspulse.uk`; proxy integration verification pending.
- PostgreSQL account lockout: implemented and integration-tested on ephemeral PostgreSQL 17.
- Nginx `auth_request`: prepared as review-only templates on draft PR #13; not installed.
- Unified Campaigns authentication: not verified against the pinned Listmonk release.
- Campaigns subdomain routing and origin TLS: pending domain registration, DNS and production validation.

No production migration, Nginx change, Listmonk configuration change or deployment is authorized by this documentation change.
