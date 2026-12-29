# Gate 1 Closure Runbook (Repo + Host Verification)

## Repo-Side Deliverables (This PR)
- `GET /api/auth/verify`: validates the session cookie against PostgreSQL session state (expiry & revocation), returning `401` when unauthenticated and `200` with `X-Auth-User` / `X-Auth-Role` headers for Nginx `auth_request`.
- `GET /api/ready`: separates schema/auth-table readiness from lightweight `/api/health` liveness.

## Remaining Host / DNS / DB Checks Before Closing Gate 1
1. **DNS & TLS:** Add `@`, `www`, and `campaigns` A records for `leadspulse.uk` -> `169.58.178.201` (DNS-only first), verify origin TLS, then enable Cloudflare proxy.
2. **Nginx `auth_request`:** Install/validate vhosts for `leadspulse.uk` (`127.0.0.1:3000`) and `campaigns.leadspulse.uk` (`127.0.0.1:9000`) with `nginx -t` and fail-closed `401`/`503` handling.
3. **Cookie Scope:** Confirm `Domain=.leadspulse.uk; HttpOnly; Secure; SameSite=Lax` on login and matching clear on logout.
4. **PostgreSQL Isolation:** Confirm least-privilege roles and no sidecar campaign DB container.
5. **Listmonk SSO:** Verify login/redirect/cookie pass, reject, and revocation across both hosts.
