# LeadPulse implementation status

Updated with each implementation PR. Statuses require evidence; code presence alone does not establish verification.

| Gate | Scope | Status | Evidence |
|---|---|---|---|
| 1 | Central authentication, first-admin lock, session JWT/cookie, AES-256-GCM, API 401 | IN PROGRESS | PR #3 CI run 52275080960 passed unit tests, typecheck, production build and ephemeral PostgreSQL 17 integration; review and security/SSO acceptance remain |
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
- [ ] First-admin race/lock behavior has dedicated automated integration coverage.
- [ ] DB session revocation and expiry have dedicated end-to-end API coverage.
- [ ] All protected API routes enforce authentication and return 401 when unauthenticated.
- [ ] CSRF review and security/dependency review complete.
- [ ] LeadPulse and Campaigns shared login proven against the pinned Listmonk release.
- [ ] Nginx `auth_request`, `/campaigns` path proxy, upstream isolation and callback behavior verified.
- [ ] Listmonk schema/migrations proven compatible with the single approved PostgreSQL database.
- [ ] CTO reviews and accepts Gate 1 before Gate 2 begins.

Unified Campaigns login contract: `docs/AUTHENTICATION_INTEGRATION.md`. OIDC provider architecture proposal: `docs/ADR_001_OIDC_PROVIDER.md`.

No production database migration or deployment is performed by this feature branch.
