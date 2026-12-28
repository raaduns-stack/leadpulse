# LeadPulse implementation status

Updated with each implementation PR. Statuses require evidence; code presence alone does not establish verification.

| Gate | Scope | Status | Evidence |
|---|---|---|---|
| 1 | Central authentication, first-admin lock, session JWT/cookie, AES-256-GCM, API 401 | IN PROGRESS | PR #7 CI run 52311263243 passed unit tests, typecheck, production build and disposable PostgreSQL integration on commit 4cda4011; expanded negative-case session tests require CI signing-key configuration; corrected on PR #9 follow-up commit and awaiting rerun |
| 2 | Record-driven discovery, claims/leases, suppression, website-first seeds, query rules and fallback | NOT STARTED | — |
| 3 | Crawling, document extraction and SSRF guard | NOT STARTED | — |
| 4 | Scrubbing, verification and enrichment | NOT STARTED | — |
| 5 | Lead filtering, export, suppression and campaign sync | NOT STARTED | — |
| 6 | Multi-sender dispatch and feedback | BLOCKED — campaign topology compatibility | — |
| 7 | Crash recovery and duplicate-send prevention | NOT STARTED | — |

## Gate 1 CI evidence

- [x] Migrations apply to disposable PostgreSQL 17 CI service.
- [x] Password hashing and verification tests pass.
- [x] AES-256-GCM round-trip and tamper rejection tests pass.
- [x] Session token signature and strict claim validation tests pass.
- [x] Five failed login attempts per account in 15 minutes trigger a persisted 15-minute lockout; successful login clears failures.
- [x] Concurrent failed-login integration test passes.
- [x] Typecheck and production build pass.
- [x] First-admin race/lock behavior has dedicated PostgreSQL integration coverage; included in PR #7 CI run 52311263243.
- [x] Database authentication rejects revoked and expired sessions; included in PR #7 CI run 52311263243.
- [ ] Additional negative cases for inactive users and session/user identity mismatch; added in PR #7 follow-up commit, CI pending.
- [ ] Full HTTP logout/session API coverage remains outstanding.
- [ ] All future data-bearing API routes must call `authenticateRequest` (or a reviewed wrapper) and return 401 when unauthenticated. No additional data-bearing API routes currently exist.
- [ ] CSRF/origin protection added to login, logout and first-admin setup in PR #7; unit tests pass. Production-domain/browser verification and broader security review remain outstanding.
- [ ] Dependency audit remediation remains outstanding; no forced Next.js major upgrade or unverified dependency override applied.
- [ ] Central authentication shared across Discovery and Campaigns proven against the pinned Listmonk release and the source specification.
- [ ] Nginx `auth_request`, `/campaigns` path proxy and upstream isolation verified.
- [ ] Listmonk schema/migrations proven compatible with the single approved PostgreSQL database.
- [ ] CTO reviews and accepts Gate 1 before Gate 2 begins.

## Authentication implementation rule

Server-rendered protected pages and future protected Route Handlers must authenticate using the shared `authenticateRequest(pool, cookieHeader)` helper. Route Handlers must return HTTP 401 when it returns `null`; do not trust JWT role claims as the authorization source. Keep intentionally public endpoints (health, setup status, login and first-admin setup) explicitly scoped. Login, logout and setup mutations must retain the same-origin request check.

Unified authentication requirements and outstanding verification: `docs/AUTHENTICATION_INTEGRATION.md`.

No production database migration or deployment is performed by this feature branch.

## Foundation and Admin Configuration increment

- [x] Provider-neutral OpenAI-compatible LLM endpoint/model/key settings; API key encrypted with AES-256-GCM and masked on read (PR #9).
- [x] Admin-managed source connector configuration for MySQL and PostgreSQL, with encrypted password storage and dynamic field mapping (PR #10).
- [x] Source connection test uses INFORMATION_SCHEMA and a read-only transaction; it only inspects table metadata and never mutates the source dataset.
- [x] CI verification passed on PR #10 run 52364430105 (run #44): unit tests, typecheck, production build, and disposable PostgreSQL integration/migration tests all green.
- [ ] Live source connection test is pending CTO-provided source engine/host/port/database/table and a provisioned read-only account. Do not attempt against the source until these values and network access are supplied.
- [ ] Add endpoint/model discovery and LLM connectivity test; manual model ID remains supported.
- [ ] Complete broader operational settings and initial setup wizard.

The source connector accepts either MySQL or PostgreSQL. Its saved configuration does not initiate discovery, crawl source rows, or change the source schema. Gate 2 remains NOT STARTED and requires explicit CTO acceptance of Gate 1.
