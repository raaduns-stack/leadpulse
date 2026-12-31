# LeadPulse implementation status

Updated with each implementation PR. Statuses require evidence; code presence alone does not establish verification.

| Gate | Scope | Status | Evidence |
|---|---|---|---|
| 1 | Central authentication, first-admin lock, session JWT/cookie, AES-256-GCM, API 401 | PASSED — CTO-approved scope | PR #34 merged; CI passed unit tests, typecheck, production build and PostgreSQL integration |
| 2 | Record-driven discovery, claims/leases, suppression, website-first seeds, query rules and fallback | PASSED | Gate 2 implementation and fallback PRs merged, including PR #41; production schema deployed |
| 3 | Crawling, document extraction and SSRF guard | PASSED — deployed | PR #80 merged and production release deployed; migration 013 and Crawlee daemon active |
| 4 | Scrubbing, verification and SearXNG/smolagents enrichment | PASSED — deployed | PR #47 merged with production fixes PRs #49–#61 |
| 5 | Lead filtering, export, suppression and campaign sync | IMPLEMENTED — deployed; live destination-dependent | PR #82 merged; authenticated Leads Explorer, status/keyword filtering, valid/enriched CSV export, transactional POPIA suppression, suppression audit, worker-proof suppressed status, and idempotent selected-list Listmonk sync implemented. Migration 014 is applied and migration integrity reports no pending migrations. Listmonk currently has no active destination list, so live segment delivery awaits an active list; no default list is invented or created. |
| 6 | Multi-sender dispatch and feedback | PASSED — deployed | PR #63 merged; sender relay and feedback loop deployed |
| 7 | Crash recovery and duplicate-send prevention | NOT STARTED | Acceptance and production restore proof remain outstanding |

## Gate 1 verification evidence

- [x] Migrations apply to disposable PostgreSQL 17 CI service.
- [x] Password hashing and verification tests pass.
- [x] AES-256-GCM round-trip and tamper rejection tests pass.
- [x] Session token signature and strict claim validation tests pass.
- [x] Five failed login attempts per account in 15 minutes trigger a persisted 15-minute lockout; successful login clears failures.
- [x] Concurrent failed-login integration test passes.
- [x] Typecheck and production build pass.
- [x] First-admin race/lock behavior has dedicated PostgreSQL integration coverage.
- [x] DB session revocation/expiry integration coverage passes.
- [x] Same-origin CSRF/origin guard protects login, logout and first-admin setup; tests pass.
- [x] Production cookie scope is `.leadspulse.uk`; session and logout cookie attributes have regression coverage.
- [x] Production deploy workflow Node version validation regex corrected and verified against Node v22.24.0.

Gate 1 is passed against the scope explicitly approved by the CTO. No additional DNS, TLS, Nginx, Listmonk, infrastructure or end-to-end Campaigns criteria are recorded as Gate 1 acceptance requirements here.

No production database migration or deployment is performed by this feature branch.
