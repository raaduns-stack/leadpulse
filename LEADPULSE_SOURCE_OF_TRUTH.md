# LeadPulse — Source of Truth

**Document status:** Project baseline  
**Owner / decision authority:** CTO  
**Engineering owner:** Lead engineer / implementation agent  
**Production domain:** https://leadpulse.uk  
**Production host:** 169.58.178.201 (Ubuntu 22.04.5 LTS, FASTPANEL)  
**Last baseline audit:** 2026-12-28

## 1. Authority and precedence

This file records confirmed project decisions and the governing engineering specifications. Apply this precedence:

1. Explicit, latest CTO decisions recorded in project discussions.
2. This source-of-truth document.
3. *Engineering specification for LeadPulse (CrawlForge)*, Technical Specification v2.2.
4. *LeadPulse (CrawlForge) - Engineering Handoff Pack* v2.2.

Where documents conflict, do not silently choose an interpretation: preserve the confirmed operational baseline and raise the unresolved decision to the CTO. Never invent requirements, credentials, integrations, schemas, or completed implementation.

## 2. Product objective

LeadPulse is a self-hosted B2B lead discovery, crawling, extraction, scrubbing, verification, enrichment, lead management and campaign platform. The MVP is a single-VPS deployment with independently maintained discovery/dashboard and campaign-engine components.

## 3. Confirmed user experience and URL contract

The public entry point is one unified LeadPulse portal on the parent domain:

- `https://leadpulse.uk/` — branded landing page with exactly two primary navigation choices.
- `https://leadpulse.uk/main` — LeadPulse main dashboard (discovery, operations, leads and settings).
- `https://leadpulse.uk/campaigns` — campaign centre (Listmonk-based campaign UI).

The root page is a navigation portal, not a third application. Both application areas must use consistent LeadPulse branding and navigation. The main dashboard must link to Campaigns; Campaigns must provide a clear route back to Main.

Keep the two application codebases/services independently deployable while presenting one domain and one user-facing portal. The engineering specification's subdomain examples are superseded by this explicit CTO-approved same-domain path structure.

**Routing constraint:** Listmonk is specified on loopback port 9000 behind Nginx. Before exposing it at `/campaigns`, prove that its base URL, static assets, API requests, redirects and login/session behavior work under a path prefix. Do not assume reverse-proxy rewriting alone is sufficient. If native subpath support is inadequate, implement and test a safe proxy/base-path solution; report any architectural trade-off to the CTO.

## 4. Target architecture

- `/opt/leadpulse` — discovery pipeline, workers, PostgreSQL application integration and Next.js dashboard.
- `/opt/campaign-engine` — Listmonk Compose stack, campaign custom theme, sender relay and reply poller.
- `/opt/leadpulse/searxng` (or the exact specification-approved location) — SearXNG configuration and enrichment sidecar integration.
- Nginx — sole public web entry point; route the portal and application paths to loopback services.
- PM2 — manage Node.js dashboard/workers/relay processes as defined by the implementation and verified process configuration.
- Docker Compose — manage Listmonk and specified sidecars.

Expected local service ports from the specifications include dashboard 3000, Listmonk 9000, SearXNG 8080, smolagents 8090, Reacher 8085 and sender relay 2525. Bind service ports to loopback or private Docker networking; verify actual configuration before changing it.

## 5. Data and pipeline requirements

- Primary discovery source: read-only connector to the specified `trustedg_alpha-marketing-saas.clients` dataset.
- Never mutate the source dataset or its schema. Track consumption, leases and retries in LeadPulse-owned storage.
- Claim records using bucketed selection and transactional `FOR UPDATE SKIP LOCKED` leases; avoid full-table random sorting.
- Normalize and crawl a valid source website directly at hop depth zero before optional search seeding, respecting admin-configured Serper behavior and caps.
- Support controlled manual keyword and bulk-URL fallback seeding.
- Crawl HTML and supported document formats (PDF, XLSX, CSV); enforce SSRF protections for private, loopback, link-local and metadata addresses, including redirects and DNS resolution.
- Scrub junk/disposable addresses and perform local MX checks; Reacher is an optional/configurable verifier and is enabled for the confirmed single-VPS MVP per the handoff pack.
- Enrichment uses self-hosted SearXNG and smolagents, with admin-controlled engines, concurrency, delay/jitter, request caps, retries and timeouts.
- Sync to Listmonk idempotently. Support filtered lead export and push-to-campaign workflows.
- Enforce suppression checks before seeding and again transactionally immediately before campaign dispatch.
- Handle opt-outs, hard bounces and deletion requests through suppression propagation, Listmonk unsubscribe/blocking, central lead status and auditable reason/timestamp.
- Use durable leases, bounded retries, exponential backoff, dead-letter handling and crash-safe duplicate prevention.

## 6. Security and privacy baseline

- Central parent-domain authentication; use secure HttpOnly cookies and the specified JWT/session model. Protect all dashboard APIs; unauthenticated API requests return 401.
- Encrypt stored sender/source credentials using AES-256-GCM and a securely managed master key.
- Never commit secrets, print secrets, expose decrypted credentials in API responses, or write secrets/PII into logs.
- Apply role/permission checks to privileged operations.
- PM2 controls must use strict process/action allowlists and argument-safe execution; never interpolate user input into a shell command.
- Restrict PostgreSQL and SMTP relay access to loopback/private networks. Public ingress is HTTPS through Nginx only (ports 80/443).
- Keep Listmonk, SearXNG, smolagents and Reacher private; do not publish their service ports.
- Preserve POPIA suppression, unsubscribe, erasure and audit requirements.

## 7. Production and engineering governance

- The production database is the only persistent application database. Do not create or use separate staging or development databases.
- An approved PR merged into GitHub `main` triggers production deployment immediately; there is no separate deployment approval step.
- GitHub is the source control and release source of truth. Do not make untracked production-only code changes. Emergency changes must be reconciled into GitHub.
- Use feature branches and pull requests; run automated checks before merge. Protect production secrets using GitHub Actions secrets and server-side secret files.
- Deploy immutable/reproducible releases where practical, run controlled migrations with a verified backup, perform health checks and retain a rollback path.
- Do not deploy nonexistent or unreviewed code. A failed build, migration, or health check must stop rollout and invoke the documented safe rollback/recovery process.
- Build and verify one pipeline stage at a time. Each stage requires migrations, TypeScript compilation, unit/integration tests and a live end-to-end acceptance check before proceeding.

## 8. Server and repository baseline (verified 2026-12-28)

- Hosting root: `/var/www/leadpulse_uk_usr/data/www/leadpulse.uk`.
- Intended application directories: `/opt/leadpulse` and `/opt/campaign-engine`.
- Runtime verified installed: Node.js v22.24.0, Docker 29.1.3, Docker Compose v2.40.3, PM2 7.1.4.
- Nginx, PostgreSQL, MySQL and Docker services were active at the baseline check.
- PostgreSQL 17 is installed. Existing database/role naming and the handoff's proposed database contract have a known mismatch; do not create, rename, migrate or drop databases/roles until the CTO resolves the naming contract.
- The GitHub repository `raaduns-stack/leadpulse` was previously audited as empty (no default branch, commits or refs). Re-check before relying on this status. No application code should be assumed deployed.
- Existing site roots were previously found to contain only placeholder `index.html` files. Re-audit before any replacement.
- FASTPANEL, Nginx, Apache, PHP-FPM, Exim, Dovecot, ProFTPD, PostgreSQL, MySQL, Fail2ban and existing unrelated hosted sites/mail services are protected infrastructure. Do not remove, reconfigure or interrupt them without explicit CTO approval and dependency checks.

## 9. Known specification caveats requiring engineering validation

- The handoff contains both a single-VPS/private-loopback topology and earlier multi-node/subdomain examples. The confirmed MVP is single VPS; do not implement multi-node networking or subdomains.
- The specification's Listmonk separate PostgreSQL sidecar and the project rule of one persistent production application database need an explicit data-boundary interpretation before provisioning any additional persistent database. Do not silently add a development/staging DB or alter the existing production DB contract.
- The source MySQL connector's actual host, read-only account, SSL settings and schema mapping must be tested before enabling discovery.
- Sender-relay examples in the specification require transactional/concurrency review before production use. In particular, hold a checked-out database client for the complete transaction, keep quota reservation and suppression check atomic with dispatch authorization, and implement genuine multi-sender selection and secret decryption; do not copy placeholder logic into production.
- Validate Listmonk path-prefix compatibility at `/campaigns` before declaring the portal route complete.

## 10. Source documents

1. **Engineering specification for LeadPulse (CrawlForge).pdf** — Technical Specification v2.2; product scope, architecture, data pipeline, security, integrations, deployment and acceptance gates.
2. **LeadPulse (CrawlForge) - Engineering Handoff Pack v2.2.pdf** — confirmed MVP deployment choices, service contracts, Docker topology and operational handoff.

The PDFs are the detailed technical references. This file captures the current agreed project decisions and flags unresolved conflicts; it does not silently rewrite the specifications.
