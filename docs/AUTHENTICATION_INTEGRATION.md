# Unified LeadPulse and Campaigns Authentication

## Binding requirements

Technical Specification v2.2 section 6.3 defines the unified authentication requirement:

- A central authentication gateway serves the LeadPulse applications.
- Successful login issues an HttpOnly, Secure JWT cookie scoped to the production parent domain.
- Nginx uses `auth_request` against the central authentication endpoint.
- Moving between Discovery & Leads and Campaigns must not require a second login.
- `MASTER_ENCRYPTION_KEY` is loaded from the bootstrap `.env` and used for AES-256-GCM credential/API-key encryption.
- On first run, `/setup` guides initial admin creation and permanently locks once the first admin exists.
- Ongoing admin user management belongs under `/settings/users`.

The production-domain target is `leadspulse.uk`; the application production cookie scope is configured for that domain. The cookie domain must be kept aligned with any future first-party subdomains used by Discovery and Campaigns.

The approved CTO database decision also requires one persistent application PostgreSQL database. The older separate Listmonk database example in the handoff is superseded by that decision; do not create a second database.

## Implementation boundary

- LeadPulse is the identity/session authority.
- Campaigns must use the central authentication gateway and shared parent-domain session as specified.
- Nginx must validate protected Campaigns requests through `auth_request`.
- Listmonk's API credential is a server-to-server integration secret, not an end-user login substitute.
- The exact Listmonk integration mechanism, session behavior and compatibility with the required Nginx authentication boundary must be verified against the pinned Listmonk release and the source specification before implementation.
- Do not assume OIDC, proxy credential injection, or any other mechanism unless explicitly approved against the source documents.
- Prove Listmonk database schema/migration compatibility with the single approved PostgreSQL database before any database/runtime changes.

## Compatibility and acceptance gate — not verified

1. One successful central LeadPulse login grants access to Discovery and Campaigns without a second login.
2. Nginx `auth_request` validates protected Campaigns requests.
3. Cookie scope and security attributes match the specification.
4. Logout, expiry, deactivation and session revocation behavior are tested across both applications.
5. Direct access to a protected Listmonk upstream is blocked.
6. `/campaigns` path routing, assets, APIs and redirects work with the exact deployed Listmonk version and configured base URL.
7. Listmonk schema/migrations coexist with the single approved database and existing ownership/grants.
8. No second end-user password authority is introduced.

If the documented requirements cannot be met by the pinned Listmonk release, stop and present evidence-backed options to the CTO. Do not invent a replacement authentication architecture.

## Current implementation status (2026-12-28)

- LeadPulse central users and DB-backed sessions: implemented on PR #3; CI passed, review pending.
- Parent-domain cookie: implemented on PR #3; application cookie scope updated for `leadspulse.uk` on this branch; proxy integration verification pending.
- PostgreSQL account lockout: implemented and integration-tested on ephemeral PostgreSQL 17.
- Nginx `auth_request`: not implemented.
- Unified Campaigns authentication: not verified against the pinned Listmonk release.
- `/campaigns` path proxy: not verified.
- Single-database Listmonk compatibility: not verified. The schema conflict reconciliation is tracked in [POSTGRESQL_CONSOLIDATED_SCHEMA_CONTRACT.md](POSTGRESQL_CONSOLIDATED_SCHEMA_CONTRACT.md); no component schema, role, grant or migration ownership is approved until the pinned Listmonk release passes the single-database compatibility gate.

No production migration, Nginx change, Listmonk configuration change or deployment is authorized by this branch.
