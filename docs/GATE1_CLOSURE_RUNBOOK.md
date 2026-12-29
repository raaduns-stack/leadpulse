# Gate 1 Closure Runbook (Repo + Host Verification)

## Repo-Side Deliverables (This PR)
- `GET /api/auth/verify`: validates the session cookie against PostgreSQL session state (expiry & revocation), returning `401` when unauthenticated and `200` with `X-Auth-User` / `X-Auth-Role` headers for Nginx `auth_request`.
- `GET /api/ready`: separates schema/auth-table readiness from lightweight `/api/health` liveness.

## Remaining Host / DNS / DB Checks Before Closing Gate 1
1. **DNS & TLS:** Add `@`, `www`, and `campaigns` A records for `leadpulse.uk` -> `169.58.178.201` (DNS-only first), verify origin TLS, then enable Cloudflare proxy.
2. **Nginx `auth_request`:** Install/validate vhosts for `leadpulse.uk` (`127.0.0.1:3000`) and `campaigns.leadpulse.uk` (`127.0.0.1:9000`) with `nginx -t` and fail-closed `401`/`503` handling.
3. **Cookie Scope:** Confirm `Domain=.leadpulse.uk; HttpOnly; Secure; SameSite=Lax` on login and matching clear on logout.
4. **PostgreSQL Isolation:** Confirm least-privilege roles and no sidecar campaign DB container.
5. **Listmonk SSO:** Verify login/redirect/cookie pass, reject, and revocation across both hosts.

## Production perimeter audit — 2026-12-29 17:27 +0100

Read-only audit of the production host found the following blockers; no production configuration was changed:

- Public DNS: apex `leadpulse.uk` resolves to `76.76.21.21`, not the VPS; `www.leadpulse.uk` resolves through Vercel; `campaigns.leadpulse.uk` has no public A answer.
- Origin TLS: direct HTTPS to the VPS returns a self-signed certificate for both portal and campaigns hostnames.
- Nginx: `nginx -t` passes, but the LeadPulse vhost currently serves the FASTPANEL static document root; no `auth_request` or application upstream routing was found.
- Runtime: Node.js v22.24.0, npm, PM2 and rsync are installed; no PM2 apps or Docker containers are running. Ports 3000 and 9000 have no listeners.
- Campaign stack: `/opt/campaign-engine` is absent. The production PostgreSQL instance contains `leadpulse_uk` and `postgres`; no `listmonk` logical database was found in the non-template database inventory.
- Database service and Nginx are active. No database, role, schema, DNS, certificate, Nginx or service changes were made.

**Gate 1 remains open.** Public DNS, valid origin TLS, Nginx fail-closed `auth_request`, Listmonk deployment/database compatibility, and end-to-end shared-cookie SSO/revocation must be completed and verified before acceptance. FASTPANEL/Nginx and public DNS changes require CTO direction under `AGENT_INSTRUCTIONS.md`.

## Deployment workflow status — 2026-12-29

- Main CI passed on merge commit `d524be84a04ba4a4aca1eb8b237cb5b986d09995` (run `52564925769`).
- The automatic production deployment run `52565096778` failed before SSH because GitHub Actions secret `PRODUCTION_HOST` is missing. The workflow also requires `PRODUCTION_USER`, `PRODUCTION_SSH_KEY` and `PRODUCTION_KNOWN_HOSTS`; the run exposed all four as unset.
- No release transfer, production build, PM2 activation or production change occurred in that deployment run.
- Do not merge additional production-bound PRs until all four repository Actions secrets are configured and a deployment run succeeds.
