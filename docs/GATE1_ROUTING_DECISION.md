# Gate 1 decision record — subdomain routing

**Decision authority:** CTO  
**Decision status:** Approved  
**Recorded:** 2026-12-28  
**Gate:** 1 — remains ON HOLD

## Binding URL and session contract

- LeadPulse: `https://leadspulse.uk`
- Listmonk Campaigns: `https://campaigns.leadspulse.uk`
- Shared parent-domain session cookie: `.leadspulse.uk`
- Nginx is the public ingress and must enforce protected Campaigns requests using `auth_request`.

This decision supersedes the earlier same-domain Campaigns route `https://leadspulse.uk/campaigns` and all path-prefix assumptions in earlier baseline documentation. The production route is the Campaigns subdomain, not `/campaigns`.

Listmonk's own UI/session SSO behavior is not established merely by Nginx perimeter authentication. The exact pinned release must pass real-session authentication, logout, expiry, revocation, static asset, API and redirect checks before Campaigns is enabled. Do not invent OIDC, credential injection or custom Listmonk modifications.

## DNS and TLS sequence

The domain is expected to be registered on 2026-12-29 and Cloudflare is the approved DNS provider. After registration and zone access are verified:

1. Preserve existing mail and verification records.
2. Add Cloudflare A records `@`, `www` and `campaigns`, each to `169.58.178.201`.
3. Keep Cloudflare proxy **off** (DNS only).
4. Verify DNS resolution and direct origin connectivity.
5. Configure the required FASTPANEL/Nginx vhosts and `auth_request` without disturbing unrelated hosted services.
6. Issue and validate origin TLS certificates for the approved hostnames.
7. Complete direct-origin route, TLS, auth, cookie and upstream-isolation tests.
8. Enable Cloudflare proxy only after all origin checks pass, then repeat external HTTPS/auth tests.

No DNS or vhost action is authorized before domain registration, zone visibility and target-path validation.

## Gate status and change control

- Stage 1 backup/test-restore and recurring-backup setup: completed. Off-host backup and a data-bearing restore are not yet verified.
- Stages 2–5: pending.
- Gate 1: **ON HOLD**.
- PRs #7–#13: remain unmerged.

This decision record is documentation only. It does not authorize production deployment, vhost installation, DNS writes, Listmonk provisioning or PR merging. Approved PR merge into `main` triggers production deployment immediately.
