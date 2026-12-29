# Unified LeadPulse and Campaigns Authentication

## Binding requirements

Technical Specification v2.2 section 6.3 requires central authentication, an HttpOnly/Secure JWT cookie scoped to the parent domain, Nginx `auth_request`, and no second login when switching between Discovery & Leads and Campaigns. `MASTER_ENCRYPTION_KEY` remains a bootstrap secret used for AES-256-GCM encryption. First-run `/setup` permanently locks after the first admin is created.

Production hosts:
- LeadPulse: `https://leadspulse.uk`
- Campaigns: `https://campaigns.leadspulse.uk`
- Shared cookie domain: `.leadspulse.uk`

The application must set and clear the same parent-domain cookie; production attributes are HttpOnly, Secure, SameSite=Lax and Path=/.

## Approved PostgreSQL topology

There is **one existing production PostgreSQL server (currently PostgreSQL 17.12)**. Do not deploy a second PostgreSQL server/container and do not create staging or development databases.

That one server hosts two separately isolated logical databases:
- `leadpulse_uk` — LeadPulse application database.
- `listmonk` — dedicated Listmonk application database.

Listmonk uses a dedicated restricted login role with only the privileges required on the `listmonk` database. It is not a superuser and has no CREATEDB, CREATEROLE or replication privileges; it has no access to `leadpulse_uk`. Do not reuse LeadPulse credentials. Database/role provisioning and Listmonk migrations are separately reviewed operations. Migrations 002/003 never create databases or roles.

The Listmonk database is logical isolation on the existing server, not another server, container or environment.

## Authentication and proxy boundary

- LeadPulse is the identity/session authority.
- Nginx validates protected Campaigns requests using `auth_request` against LeadPulse's DB-backed session endpoint.
- The subrequest forwards the browser's `leadpulse_session` cookie. A 2xx authorizes; 401 rejects; 5xx fails closed.
- Listmonk's API credential is server-to-server only, not an end-user login substitute.
- Nginx perimeter authentication does not itself prove that Listmonk's own login UI is transparently SSO-integrated. Verify the pinned Listmonk release's UI/session behavior before enabling Campaigns for users.
- Verify Listmonk redirects, static assets, API calls and URL/base-path behavior on `campaigns.leadspulse.uk`.
- Listmonk binds to loopback/internal networking only; port 9000 is never public.
- No OIDC, credential injection, frontend patch or custom Listmonk build is assumed.

## Prepared configuration and health contract

- Nginx review templates: `deploy/nginx/leadspulse.uk.conf.template`, `deploy/nginx/campaigns.leadspulse.uk.conf.template`, and `deploy/nginx/leadpulse-auth.conf.template`.
- `/api/health` is process liveness and does not depend on PostgreSQL.
- `/api/ready` checks PostgreSQL connectivity and presence of `users`, `user_sessions`, and `login_attempt_limits`; it returns only generic status.
- Login, logout, session introspection, first-run setup and health endpoints are explicit public Nginx exceptions. Other API routes are protected by `auth_request`.
- Templates require FASTPANEL-specific review and are not installed.

## Migration review

- `002_auth_and_sessions.sql`: creates `users` and `user_sessions`, role constraint, FK, revocation flag and session index.
- `003_login_rate_limits.sql`: creates `login_attempt_limits`, non-negative counter constraint and update-time index.
- `IF NOT EXISTS` prevents duplicate-object errors but does not repair incompatible pre-existing definitions.
- Neither migration creates databases, roles, grants, extensions or servers.
- Apply 002 before 003, only to `leadpulse_uk`, after backup, schema-drift and ownership/grant review.
- Full static review: `docs/MIGRATION_REVIEW_002_003.md`.

## Gate 1 — ON HOLD

Acceptance requires evidence for parent-domain cookie set/clear, protected API 401 behavior, auth_request pass/reject/fail-closed behavior, shared UI access, AES-256-GCM and secret redaction, liveness/readiness separation, logical Listmonk DB isolation, TLS and route/asset/API behavior. CTO must explicitly accept Gate 1 before any PR merge or later gate.

No production database, Nginx, DNS, Listmonk or application runtime changes are authorized by this preparation branch.
