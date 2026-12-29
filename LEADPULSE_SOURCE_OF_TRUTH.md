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

**Main-branch authority rule (CTO directive):** The authoritative, operative engineering instructions and project decisions are the versions committed to GitHub `main`. A feature branch, pull request, local checkout, chat summary, or unmerged document is proposed work only and must not supersede `main`. Before every task, read this file, `AGENT_INSTRUCTIONS.md`, `docs/TECHNICAL_SPECIFICATION_V2.2.md`, and `docs/ENGINEERING_HANDOFF_V2.2.md` from the current `main` branch. Update the relevant source-of-truth documentation in the same approved change as any material implementation or decision change. If `main` does not contain a required decision, stop and obtain CTO direction rather than treating an unmerged branch as authority.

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
- `/opt/campaign-engine` — Listmonk runtime/Compose stack (no database container), campaign custom theme, sender relay and reply poller.
- `/opt/leadpulse/searxng` (or the exact specification-approved location) — SearXNG configuration and enrichment sidecar integration.
- Nginx — sole public web entry point; route the portal and application paths to loopback services.
- PM2 — manage Node.js dashboard/workers/relay processes as defined by the implementation and verified process configuration.
- Docker Compose — manage Listmonk and specified sidecars. Under the CTO-approved Option A topology, Compose must not provision a PostgreSQL database container or persistent database volume.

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

## 8. Server and repository baseline (read-only audit 2026-12-28)

- Hosting root: `/var/www/leadpulse_uk_usr/data/www/leadpulse.uk`.
- Intended application directories: `/opt/leadpulse` and `/opt/campaign-engine`.
- Runtime verified installed: Node.js v22.24.0, Docker 29.1.3, Docker Compose v2.40.3, PM2 7.1.4.
- PostgreSQL cluster `17/main` is online on port `5432`. Databases present: `leadpulse_uk` (owner `postgres`), `postgres`, and `template1`. The only non-system schema found in the inspected databases was `public` in `leadpulse_uk`. Login role `leadpulse_uk` exists and is non-superuser; the `leadpulse_uk_grp` role exists without login. No database, role, schema, extension, or data was changed during this audit.
- Docker Engine 29.1.3 is installed and responding; audit found zero containers and zero Docker volumes.
- `/opt/leadpulse` contains only `.git`, `README.md`, `LEADPULSE_SOURCE_OF_TRUTH.md`, and `AGENT_INSTRUCTIONS.md`. No application source, package manifest, or PM2 ecosystem configuration was found. `/opt/campaign-engine` is absent.
- `pm2 list` returned no managed applications. No PM2 ecosystem configuration was found in the inspected application and web-root paths. Worker entry points and memory limits therefore cannot be validated against deployed code. Open PR #1's starter skeleton does not provide the crawler/enrichment/sync/scheduler/relay worker artifacts needed to freeze the PM2 contract.
- The host has a local MySQL service/databases for hosting infrastructure. This does not establish the engine or endpoint of the external lead-source dataset.
- GitHub repository `raaduns-stack/leadpulse` has `main` plus open bootstrap and documentation PRs. Open PR #1 contains a starter Node/TypeScript/PostgreSQL skeleton and CI workflow; it is not present in the audited `/opt/leadpulse` production checkout and is not a deployed application.
- FASTPANEL, Nginx, Apache, PHP-FPM, Exim, Dovecot, ProFTPD, PostgreSQL, MySQL, Fail2ban and existing unrelated hosted sites/mail services are protected infrastructure. Do not remove, reconfigure or interrupt them without explicit CTO approval and dependency checks.

## 9. Resolved decisions and remaining engineering gates

### 9.1 Database topology — CTO decision, 2026-12-28

The CTO selected **Option A**: exactly one PostgreSQL instance and one persistent application database for the production application. Component data must be isolated by schema within that same database, but only if each component (especially Listmonk) demonstrably supports the required schema selection, migrations, extensions, and ownership model.

- Use the existing host PostgreSQL 17 cluster as the target instance; do not deploy the handoff's `listmonk-db` PostgreSQL 16 container or its `listmonk_pgdata` persistent volume.
- No second logical application database, remote campaign database, staging database, or development database is permitted.
- `DATABASE_URL` is the canonical LeadPulse application connection to the single approved database.
- `CAMPAIGN_DATABASE_URL`, if retained as a component-specific connection alias, must resolve to the same PostgreSQL instance and the same database; it must not create a second database boundary. Its role/schema permissions remain subject to compatibility testing.
- `REMOTE_CAMPAIGN_DATABASE_URL` is not part of the single-VPS MVP runtime contract and must not be used.
- The final database name, ownership, roles, schema names, grants, and migration ownership are not yet frozen. Existing host inventory is evidence only; do not create, rename, alter, migrate, or drop any database, role, schema, or grant until the Listmonk compatibility spike and a read-only permission design are reviewed.
- Required gate: prove that the selected Listmonk version can connect to the one approved database while isolating its objects from LeadPulse, without requiring a separate database or sidecar. If it cannot, stop and return to the CTO; do not silently violate Option A.

### 9.2 Source database engine

The technical specification calls for a configurable source connector (`engine`, host, port, database, table, read-only credentials and SSL mode) and dynamic field mapping. The actual external source engine, endpoint, schema and read-only account have not been verified. `trustedg_alpha-marketing-saas.clients` is the specified dataset/table reference, not proof of a MySQL or PostgreSQL engine. The host's local MySQL installation is unrelated evidence. Verify the external connector using an approved read-only connection before enabling discovery; never infer its engine from local services.

### 9.3 PM2 process contract — audit decision, 2026-12-28

The CTO selected **audit actual implementation first**. The read-only audit found no PM2-managed applications, no ecosystem configuration in the inspected paths, no application source tree, and no `/opt/campaign-engine`. Consequently, no worker entry point, process name, shutdown timeout, or memory limit is verified. Do not choose either draft contract or create a PM2 configuration until implementation files exist and their actual entry points and runtime memory behavior can be checked.

Known draft drift to reconcile against real code: dashboard name `web-dashboard` vs `leadpulse-web`; crawler script `dist/workers/daemon.js` vs `dist/workers/crawleeDaemon.js`; crawler memory cap `2G` vs `1500M`; enrichment cap `512M` vs `768M`; and reply-poller script path differences. The eventual PM2 contract must be recorded in one version-controlled `ecosystem.config.js` and must match built artifacts.

### 9.4 PostgreSQL schema reconciliation — CTO decision, 2026-12-29

The CTO selected **Option C**: reconcile Technical Specification v2.2 and Engineering Handoff Pack v2.2 field by field into one consolidated schema contract. The working contract is `docs/POSTGRESQL_CONSOLIDATED_SCHEMA_CONTRACT.md`.

- The contract records source conflicts, proposed canonical resolutions, operational requirements and unresolved product/operational semantics.
- Its proposed choices are documentation proposals, not authority to execute migrations. Specific confirmations and Listmonk compatibility remain gates.
- Preserve both original PDFs as immutable references; do not silently rewrite either baseline.
- No production database, schema, role, grant, extension, data or migration was changed or authorized by this decision.
- The single-instance/single-database Option A remains binding.

### 9.5 Other mandatory engineering gates

- The handoff contains earlier multi-node/subdomain examples. The confirmed MVP is single VPS; do not implement multi-node networking or subdomains.
- Sender-relay examples require transactional/concurrency review before production use. Hold a checked-out database client for the complete transaction, keep quota reservation and suppression check atomic with dispatch authorization, and implement genuine multi-sender selection and secret decryption; do not copy placeholder logic into production.
- Validate Listmonk path-prefix compatibility at `/campaigns` before declaring the portal route complete: base URL, static assets, API calls, redirects, login/session cookies and Nginx behavior.
- Open PR #1's `.github/workflows/ci.yml` defines an ephemeral PostgreSQL 17 service named `leadpulse_ci` on a GitHub-hosted CI runner for integration tests. It is runner-scoped and disposable, is not a production/staging/development database, and must never connect to or use production data or credentials. This CI-only test service is distinct from persistent application infrastructure.
- No database provisioning, migration, container startup, PM2 process creation, or production deployment is authorized by this documentation update. Compatibility checks must pass first.

## 10. Source documents and living Markdown references

The two supplied v2.2 PDFs have been represented in the repository as maintained Markdown engineering baselines:

1. **Technical Specification v2.2** — original source: `Engineering specification for LeadPulse (CrawlForge).pdf`; living repository document: [`docs/TECHNICAL_SPECIFICATION_V2.2.md`](docs/TECHNICAL_SPECIFICATION_V2.2.md). Covers product scope, architecture, data pipeline, security, integrations, deployment and acceptance gates.
2. **Engineering Handoff Pack v2.2** — original source: `LeadPulse (CrawlForge) - Engineering Handoff Pack v2.2.pdf`; living repository document: [`docs/ENGINEERING_HANDOFF_V2.2.md`](docs/ENGINEERING_HANDOFF_V2.2.md). Covers schema/migration areas, runtime/environment contracts, Docker sidecars, service interfaces and operational handoff.

**Maintenance rule:** update the relevant Markdown section as code is implemented. Use the status values `NOT STARTED`, `IN PROGRESS`, `IMPLEMENTED`, `VERIFIED`, `BLOCKED` and `SUPERSEDED`; attach PR/commit, code path, migration, test and verification evidence. A requirement is not `VERIFIED` merely because code exists. Record CTO-approved deviations here and in the decision log; do not silently rewrite historical requirements.

The Markdown files are living navigation/traceability baselines, not page-perfect reproductions of every PDF diagram, DDL block, configuration example or API payload. The original PDF attachments remain the immutable v2.2 reference artifacts in the project conversation and are not yet stored as binary files in GitHub. Verify exact technical details against those PDFs before implementation. This source-of-truth file continues to record later CTO decisions and verified server audit findings.
