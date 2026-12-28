# Production deployment

## Approved production domain and routing

The CTO-approved production routing contract is:

- LeadPulse: `https://leadspulse.uk`
- Listmonk Campaigns: `https://campaigns.leadspulse.uk`
- Cookie scope: `.leadspulse.uk`
- Production VPS: `169.58.178.201`

Subdomain routing supersedes the earlier `/campaigns` path-prefix proposal. Do not install a production Listmonk path-prefix vhost or use `https://leadspulse.uk/campaigns` as the Campaigns URL.

The domain is expected to be registered on 2026-12-29. Cloudflare is the approved DNS provider. Until registration and zone access are verified, DNS and public vhost cutover remain pending.

## DNS and TLS rollout order

After registration and Cloudflare zone availability are confirmed:

1. Inventory existing DNS records and preserve all mail/security/verification records, including MX, SPF, DKIM and DMARC.
2. Create A records for `@`, `www` and `campaigns`, each targeting `169.58.178.201`.
3. Set all three records to **DNS only** (Cloudflare proxy off).
4. Verify authoritative DNS resolution and direct origin connectivity for each hostname.
5. Configure the FASTPANEL/Nginx vhosts for `leadspulse.uk`, `www.leadspulse.uk` and `campaigns.leadspulse.uk`, preserving unrelated FASTPANEL configuration. Campaigns must use the approved Nginx `auth_request` boundary.
6. Issue and verify valid origin TLS certificates covering the required hostnames. Confirm SNI, certificate chain, hostname coverage and HTTPS behavior directly against the origin.
7. Verify LeadPulse routes, Campaigns auth pass/reject/fail-closed behavior, session cookie scope, upstream isolation and real Listmonk UI/session behavior.
8. Only after origin DNS, TLS and application checks pass, enable Cloudflare proxy for the approved records and repeat external HTTPS/auth checks.

Do not enable the Cloudflare proxy before valid origin TLS and direct-origin verification. Do not overwrite the existing FASTPANEL vhost wholesale or interrupt unrelated hosted sites/services.

## Deployment workflow

The `Deploy production` workflow runs only after the `CI` workflow completes successfully for a push to `main`. It checks out the exact CI-tested commit SHA; it does not deploy pull-request commits.

### GitHub Actions repository secrets

Configure these secrets before merging a change that should deploy:

- `PRODUCTION_HOST`: production VPS hostname or IP.
- `PRODUCTION_USER`: SSH account that owns/runs the LeadPulse PM2 process and can write under `/opt/leadpulse`.
- `PRODUCTION_SSH_KEY`: private SSH key for that account (never commit it).
- `PRODUCTION_KNOWN_HOSTS`: independently verified SSH host-key line(s) for the production host. Do not generate trust dynamically with `ssh-keyscan` in the workflow.

The account must have Node.js 22+, npm, PM2 and rsync installed. It must be able to create `/opt/leadpulse/releases`, read the existing `/opt/leadpulse/.env`, and manage its own PM2 process. Do not grant broad passwordless sudo merely to satisfy deployment.

## Release behavior

- Transfers the tested commit into `/opt/leadpulse/releases/<commit-sha>`.
- Excludes Git metadata, dependency/build directories and the server-owned `.env`.
- Requires the existing bootstrap `/opt/leadpulse/.env`; it never creates or overwrites secrets.
- Installs locked dependencies, builds Next.js, atomically switches `/opt/leadpulse/current`, reloads the `web-dashboard` PM2 process and checks `http://127.0.0.1:3000/api/health`.
- Restores the previous release if activation or the health check fails.

The PM2 definition in `ecosystem.config.js` currently starts only the implemented Next.js dashboard. Worker, campaign-engine, Docker, Nginx and PostgreSQL lifecycle changes are deliberately not part of this workflow.

## Database and infrastructure boundary

This workflow does not run migrations, create databases/roles/schemas, change Nginx/FASTPANEL configuration, or start/stop unrelated services. Production migrations require a separately reviewed and authorized operation against the single production application database server.

A successful GitHub Actions deployment is not proof that every product gate is complete; verify the public routes and application behavior after deployment.

## Gate 1 status

Gate 1 remains **ON HOLD**. Draft PR #13 and PRs #7–#12 remain unmerged. Domain registration, DNS, origin TLS, production vhost integration, Listmonk provisioning/runtime, real-session SSO and final Gate 1 acceptance evidence remain pending.

This document update is review-only. It does not register the domain, change DNS, install vhosts, issue certificates, provision databases/roles, deploy Listmonk or modify production services.
