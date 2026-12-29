# LeadPulse implementation status

Updated with each implementation PR. Statuses require evidence; code presence alone does not establish verification.

| Gate | Scope | Status | Evidence |
|---|---|---|---|
| 1 | Central authentication, first-admin lock, session JWT/cookie, AES-256-GCM, API 401 | IN PROGRESS | PR #34 CI run 52564537897 passed unit tests, typecheck, production build, PostgreSQL 17 integration and migration integrity; PR #27 readiness/perimeter implementation is under separate CI run 52564648527 |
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
- [x] First-admin race/lock behavior has dedicated PostgreSQL integration coverage; included in PR #34 CI run 52564537897.
- [x] DB session revocation/expiry integration coverage passes in PR #34 CI run 52564537897. Full HTTP logout/session API coverage remains outstanding.
- [ ] All protected API routes enforce authentication and return 401 when unauthenticated.
- [x] Same-origin CSRF/origin guard protects login, logout and first-admin setup; tests pass in PR #34 CI run 52564537897.
- [x] Production cookie scope is `.leadpulse.uk`; session and logout cookie attributes have regression coverage in PR #34 CI run 52564537897.
- [x] Production deploy workflow Node version validation regex corrected and verified against Node v22.24.0; included in PR #34.
- [ ] Central authentication shared across Discovery and Campaigns proven against the pinned Listmonk release and the source specification.
- [ ] Nginx `auth_request`, `/campaigns` path proxy and upstream isolation verified.
- [ ] Listmonk schema/migrations proven compatible with the single approved PostgreSQL database.
- [ ] CTO reviews and accepts Gate 1 before Gate 2 begins.

## Production perimeter audit — 2026-12-29 17:27 +0100

- [ ] Public DNS cutover: apex resolves to `76.76.21.21`, `www` resolves through Vercel, and `campaigns` has no public A answer; none points to `169.58.178.201`.
- [ ] Origin TLS: direct HTTPS to the VPS presents a self-signed certificate for portal and campaigns.
- [ ] Nginx: syntax passes, but current LeadPulse vhost serves the FASTPANEL static root; no `auth_request` or app upstream wiring is present.
- [ ] Runtime: Node.js/npm/PM2/rsync installed; no PM2 applications or Docker containers. Ports 3000 and 9000 have no listeners.
- [ ] Campaigns: `/opt/campaign-engine` and the `listmonk` logical database are absent. Shared-cookie SSO and revocation cannot yet be tested.
- [x] PostgreSQL and Nginx services are active; no production configuration or data was changed during this audit.

Gate 1 remains `IN PROGRESS` pending public DNS/TLS, Nginx perimeter, Listmonk topology and end-to-end SSO verification. FASTPANEL/Nginx and public DNS changes require CTO direction under `AGENT_INSTRUCTIONS.md`.

Unified authentication requirements and outstanding verification: `docs/AUTHENTICATION_INTEGRATION.md`.

No production database migration or deployment is performed by this feature branch.
