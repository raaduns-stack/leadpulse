# LeadPulse implementation status

Updated with each implementation PR. Statuses require evidence; code presence alone does not establish verification.

| Gate | Scope | Status | Evidence |
|---|---|---|---|
| 1 | Central authentication, first-admin lock, session JWT/cookie, AES-256-GCM, Nginx auth boundary and Campaigns SSO | ON HOLD — production verification pending | PR #13 CI run #59 passed; production remediation Stage 1 backup/restore and recurring backup completed; Stages 2–5 pending |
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
- [x] Typecheck and production build pass on PR #13 head (CI Run #59).
- [ ] All protected API routes enforce authentication and return 401 when unauthenticated in production.
- [ ] Real production-session auth pass/reject/fail-closed behavior verified through Nginx `auth_request`.
- [ ] Shared LeadPulse-to-Listmonk UI/session SSO proven against the pinned Listmonk release.
- [ ] DNS, FASTPANEL/Nginx vhosts and valid origin TLS verified for `leadspulse.uk` and `campaigns.leadspulse.uk`.
- [ ] Listmonk database/schema compatibility and least-privilege role isolation verified.
- [ ] Listmonk runtime deployed and direct upstream access blocked.
- [ ] CTO reviews and explicitly accepts Gate 1 before Gate 2 begins.

## Approved routing contract

- LeadPulse: `https://leadspulse.uk`
- Campaigns/Listmonk: `https://campaigns.leadspulse.uk`
- Shared cookie domain: `.leadspulse.uk`
- Routing: separate subdomains; this supersedes the earlier `/campaigns` path-prefix proposal.
- DNS rollout: Cloudflare A records `@`, `www`, `campaigns` → `169.58.178.201`, initially DNS-only; origin connectivity and TLS must pass before enabling Cloudflare proxy.

## Production remediation stages

1. Backup and test-restore: completed. Recurring daily backup is configured. Off-host backup and data-bearing restore remain unverified.
2. Domain registration, Cloudflare DNS, FASTPANEL/Nginx subdomain vhosts and valid origin TLS: pending registration and zone access.
3. Isolated Listmonk database/role and runtime least-privilege verification: pending.
4. Listmonk deployment plus real-session auth and SSO checks: pending.
5. Return complete verification evidence for CTO Gate 1 sign-off: pending.

Gate 1 remains ON HOLD. PRs #7–#13 must remain unmerged until the required evidence is complete and the CTO explicitly accepts Gate 1.
