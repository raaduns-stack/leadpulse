# LeadPulse implementation status

Updated with each implementation PR. Statuses require evidence; code presence alone does not establish verification.

| Gate | Scope | Status | Evidence |
|---|---|---|---|
| 1 | Central authentication, first-admin lock, session JWT/cookie, AES-256-GCM, API 401 | PASSED — CTO-approved scope | PR #34 merged; CI run 52564925769 passed unit tests, typecheck, production build, PostgreSQL 17 integration and migration integrity |
| 2 | Record-driven discovery, claims/leases, suppression, website-first seeds, query rules and fallback | NOT STARTED | — |
| 3 | Crawling, document extraction and SSRF guard | NOT STARTED | — |
| 4 | Scrubbing, verification and enrichment | NOT STARTED | — |
| 5 | Lead filtering, export, suppression and campaign sync | NOT STARTED | — |
| 6 | Multi-sender dispatch and feedback | IN PROGRESS — isolated Listmonk schema and relay implementation PR #63 | Typecheck, 40 unit tests and production build pass; production deployment pending PR merge |
| 7 | Crash recovery and duplicate-send prevention | NOT STARTED | — |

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
