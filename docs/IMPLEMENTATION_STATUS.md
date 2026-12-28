# LeadPulse implementation status

Updated with each implementation PR. Statuses require evidence; code presence alone is not verification.

| Gate | Scope | Status | Evidence |
|---|---|---|---|
| 1 | Central authentication, first-admin lock, session JWT/cookie, AES-256-GCM, API 401 | IN PROGRESS | Feature PR pending CI and review |
| 2 | Record-driven discovery, claims/leases, suppression, website-first seeds, query rules and fallback | NOT STARTED | — |
| 3 | Crawling, document extraction and SSRF guard | NOT STARTED | — |
| 4 | Scrubbing, verification and enrichment | NOT STARTED | — |
| 5 | Lead filtering, export, suppression and campaign sync | NOT STARTED | — |
| 6 | Multi-sender dispatch and feedback | BLOCKED — campaign topology compatibility | — |
| 7 | Crash recovery and duplicate-send prevention | NOT STARTED | — |

## Gate 1 acceptance evidence

- [ ] Migration applies to disposable PostgreSQL 17 CI service.
- [ ] First-admin setup is race-safe and locks after first user.
- [ ] Password hashing and verification tests pass.
- [ ] AES-256-GCM round-trip and tamper rejection tests pass.
- [ ] Session token signature, expiry, strict claim validation and DB revocation checks pass.
- [ ] Five failed login attempts per account within 15 minutes trigger a PostgreSQL-persisted 15-minute lockout; successful login clears failures.
- [ ] Concurrent failed-login requests cannot bypass the account lockout.
- [ ] LeadPulse and Campaigns share one central identity/session; Listmonk does not require a second user login.
- [ ] Session cookie is HttpOnly, Secure in production, SameSite=Lax and parent-domain scoped.
- [ ] Unauthenticated protected API requests return 401.
- [ ] Typecheck and production build pass.
- [ ] No secrets or plaintext credentials appear in responses/logs.
- [ ] CTO reviews and accepts the gate before Gate 2 begins.

Unified Campaigns login contract and OIDC integration gate: `docs/AUTHENTICATION_INTEGRATION.md`. Listmonk native OIDC is documented; LeadPulse OIDC provider, Listmonk client configuration, Nginx `/campaigns` proxy and single-database compatibility remain unimplemented/unverified.

No production migration or deployment is performed by this feature branch.
