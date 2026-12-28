# LeadPulse implementation status

Updated with each implementation PR. Statuses require evidence; code presence alone does not establish verification.

| Gate | Scope | Status | Evidence |
|---|---|---|---|
| 1 | Central authentication, first-admin lock, session JWT/cookie, AES-256-GCM, API 401 | CTO ACCEPTED — follow-up verification tracked | CTO explicitly accepted Gate 1 on 2026-12-28. Outstanding compatibility and HTTP verification remains listed below; acceptance authorises Gate 2 work. |
| 2 | Record-driven discovery, claims/leases, suppression, website-first seeds, query rules and fallback | IN PROGRESS — source indexer and local lease engine prepared | Bounded keyset source-ID indexer and atomic local claim/reaper implementation added in PR #12. CI pending. No live source connection or scan performed. |
| 3 | Crawling, document extraction and SSRF guard | NOT STARTED | — |
| 4 | Scrubbing, verification and enrichment | NOT STARTED | — |
| 5 | Lead filtering, export, suppression and campaign sync | NOT STARTED | — |
| 6 | Multi-sender dispatch and feedback | BLOCKED — campaign topology compatibility | — |
| 7 | Crash recovery and duplicate-send prevention | NOT STARTED | — |

## Gate 1 follow-up verification

CTO acceptance authorises Gate 2 implementation. The following engineering verification remains open and must be completed before production rollout of dependent features:

- [ ] Additional negative cases for inactive users and session/user identity mismatch.
- [ ] Full HTTP logout/session API coverage.
- [ ] Production-domain/browser verification of CSRF/origin behavior.
- [ ] Dependency audit remediation; no forced Next.js major upgrade or unverified dependency override.
- [ ] Central authentication compatibility with the pinned Listmonk release and the source specification.
- [ ] Nginx `auth_request`, `/campaigns` proxy and upstream isolation verification.
- [ ] Listmonk schema/migrations compatibility with the single approved PostgreSQL database.

## Gate 1 authentication implementation rule

Server-rendered protected pages and protected Route Handlers authenticate using the shared `authenticateRequest(pool, cookieHeader)` helper. Route Handlers return HTTP 401 when it returns `null`; database role is authoritative, not JWT role claims. Intentionally public endpoints remain explicitly scoped. Login, logout and setup mutations retain same-origin request checks.

Unified authentication requirements: `docs/AUTHENTICATION_INTEGRATION.md`.

## Foundation and Admin Configuration

- [x] Provider-neutral OpenAI-compatible LLM endpoint/model/key settings; API key encrypted with AES-256-GCM and masked on read (PR #9).
- [x] Admin-managed source connector configuration for MySQL and PostgreSQL, with encrypted password storage and dynamic field mapping (PR #10).
- [x] Source connection test uses INFORMATION_SCHEMA and a read-only transaction; it only inspects table metadata and never mutates the source dataset.
- [x] PR #10 CI run #49 passed unit tests, typecheck, production build and disposable PostgreSQL integration/migration tests.
- [ ] Live source connection test awaits source engine/host/port/database/table and a provisioned read-only account. Do not connect until supplied and verified.

## Gate 2 — Record-Driven Discovery

- [x] Local schema foundation for claims, leases, seed queue, suppression, keyword campaigns and admin-authored query rules is prepared in PR #11.
- [x] Deterministic 0–1023 record bucket function hashes the stable source ID; bucket exists only in LeadPulse PostgreSQL, never the source database.
- [x] Read-only, keyset-paginated source-ID indexing into the local claims ledger, batches capped at 5,000, source transactions explicitly read-only.
- [x] Atomic `FOR UPDATE SKIP LOCKED` local claim/lease and expired-lease recovery; concurrent PostgreSQL integration coverage added.
- [ ] Suppression-first checks, website-first seed insertion and normalized root-origin deduplication.
- [ ] Rule templating, conditions, dry-run preview, query caps and Serper quota pause.
- [ ] Manual keyword and bulk URL fallback.
- [ ] Admin dashboard, telemetry and integration tests.
- [ ] CTO supplies and verifies read-only source connection settings before any source connection or indexing run. The connector must map the source primary-key column to LeadPulse token `id`.

Bucket decision: option B — derive a deterministic bucket from each stable source record ID and persist it only in the local application PostgreSQL ledger. A one-time, keyset-paginated read-only index pass over source IDs is required to populate the local ledger. The source table is never altered. The indexer code is prepared; no live source scan has been run.

Production database policy: the single production PostgreSQL database is the only persistent application database. CI integration tests use disposable GitHub Actions PostgreSQL service only; no staging or development application database is created.
