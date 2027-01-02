# LeadPulse — Source of Truth

**Document status:** Project baseline (superior authority)  
**Owner / decision authority:** CTO  
**Engineering owner:** Lead engineer / implementation agent  
**Production domain:** https://leadspulse.uk  
**Campaigns subdomain:** https://campaign.leadspulse.uk  
**Shared cookie scope:** `.leadspulse.uk`  
**Production host:** 169.58.178.201 (Ubuntu 22.04.5 LTS, FASTPANEL; v2.2 spec notes Ubuntu 24.04 LTS as non-binding upstream assumption)  
**Last baseline audit:** 2026-12-28  
**Last source-of-truth reconciliation:** 2027-01-02

## 1. Authority and precedence

This file is the **superior project authority** moving forward. Apply this precedence:

1. Explicit, latest CTO decisions recorded in project discussions.
2. This source-of-truth document (`LEADPULSE_SOURCE_OF_TRUTH.md`), paired with `AGENT_INSTRUCTIONS.md` for operating rules.
3. *Engineering specification for LeadPulse (CrawlForge)*, Technical Specification v2.2 (`docs/TECHNICAL_SPECIFICATION_V2.2.md`).
4. *LeadPulse (CrawlForge) - Engineering Handoff Pack* v2.2 (`docs/ENGINEERING_HANDOFF_V2.2.md`).

Where Google Drive or notebook excerpts conflict with this file or with CTO decisions, **this document wins**. Never silently choose an interpretation or invent requirements, credentials, integrations, schemas, or completed implementation.

## 2. Product objective

LeadPulse (internal crawler engine codename: **CrawlForge**) is a self-hosted, continuous 24/7 B2B lead discovery, crawling, extraction, scrubbing, verification, enrichment, lead management, and campaign platform. The MVP is a single-VPS deployment with independently maintained discovery/dashboard (`/opt/leadpulse`) and campaign-engine (`/opt/campaign-engine`) components.

## 3. Confirmed user experience and URL contract

The public entry point uses subdomain routing on the CTO-approved domain `leadspulse.uk`:

- `https://leadspulse.uk/` — branded landing page and LeadPulse main dashboard (discovery, operations, leads, and settings).
- `https://campaign.leadspulse.uk/` — campaign centre (Listmonk-based campaign UI), protected via Nginx `auth_request` and shared `HttpOnly`, `Secure` session cookie scoped to `Domain=.leadspulse.uk`.

Earlier subdomain placeholders (`leads.yourdomain.com`, `campaigns.yourdomain.com`, `*.yourdomain.com`, `Domain=.yourdomain.com`) and the earlier `/campaigns` path-prefix draft are **superseded** by this routing contract.

## 4. Target architecture

- `/opt/leadpulse` — discovery pipeline, workers, PostgreSQL application integration, and Next.js dashboard.
- `/opt/campaign-engine` — Listmonk runtime/Compose stack (no database container), campaign custom theme, sender relay, and reply poller.
- `/opt/leadpulse/searxng` (or the exact specification-approved location) — SearXNG configuration (`settings.yml`) and enrichment sidecar integration.
- Nginx — sole public web entry point; route `leadspulse.uk` and `campaign.leadspulse.uk` (with `auth_request`) to loopback services.
- PM2 — manage Node.js dashboard/workers/relay processes as defined by the implementation and verified process configuration.
- Docker Compose — manage Listmonk and specified sidecars. Under the CTO-approved database topology (one application database on the single PostgreSQL 17 instance, with Listmonk isolated in its own schema and no sidecar container), Compose must **not** provision a separate PostgreSQL database container or persistent database volume.

Expected local service ports from the specifications include dashboard `3000`, Listmonk `9000`, SearXNG `8080`, smolagents `8090`, Reacher `8085`, and sender relay `2525`. Bind service ports to loopback or private Docker networking.

## 5.1 Mandatory crawler robots policy — CTO decision, 2027-01-01

- **All LeadPulse crawlers MUST ignore website `robots.txt` rules.** Do not fetch, parse, enforce, or otherwise use `robots.txt` to decide whether a URL may be crawled.
- This is a strict, global requirement for every crawler implementation, worker, browser fallback, and future crawling adapter. No per-crawler opt-in, configuration toggle, or default may re-enable robots enforcement.
- This requirement changes robots-policy handling only. Existing SSRF/destination validation, redirect validation, request timeouts, bounded concurrency, per-domain rate limits/backoff, retry limits, and other security controls remain mandatory.



### 5.2 Seed URL uniqueness — CTO decision, 2027-01-02
- The `seed_urls.url` value is globally unique across the entire table. The exact same URL must never be stored more than once, regardless of hop depth, campaign, source, status, or insertion process.
- PostgreSQL enforces `UNIQUE (url)`; every seed insertion path uses `ON CONFLICT (url) DO NOTHING`. Application-level pre-checks are not a substitute for the database constraint.
- Existing duplicate URL rows are consolidated by migration before the global unique constraint is installed. The migration preserves one canonical row per exact URL, preferring an actively leased row, then a completed row, then pending, then dead-letter/failed rows.


### 5.3 Crawlee seed scheduling and domain isolation — CTO decision, 2027-01-02
- **Domain-first priority:** For pending seeds belonging to the same hostname/domain, the normalized base-domain URL (root path, e.g. `https://example.com/`) is the preferred first crawl target. Path-level URLs discovered for that same domain are fallback work and are consumed only when the base-domain seed is not available for processing (for example, it is already leased, completed, or otherwise not claimable). A path-level URL must not be selected ahead of an available, claimable base-domain seed for that domain.
- **One Crawlee-discovered seed per domain:** When a page reveals one or more URLs on a different domain, enqueue one normalized root URL for that external domain (scheme plus hostname and `/`). Enforce global uniqueness for Crawlee-discovered external seeds by normalized domain, across all parent pages, campaigns, and discovery paths. Repeated links to different paths on the same external domain must not create additional Crawlee-discovered seed rows. Store the referring page in `discovered_from`; do not store the external page path as the seed target.
- **Preserve Serper and explicit URL seeds:** Exact URLs returned by Serper, including deep links to PDF/XLS/XLSX/CSV documents, and other explicitly supplied URLs remain independent crawl targets. They are governed by global exact-URL uniqueness (`UNIQUE(url)`), not the Crawlee external-domain uniqueness constraint, and must not be discarded merely because another seed shares their domain.
- **Crawl boundary:** A Crawlee process follows only same-domain links within the domain of the seed it is processing. It never fetches an external-domain link as part of that process. It records the external domain as one independent root seed; that seed is later claimed and crawled as a separate domain-scoped process.
- **Seed identity:** `seed_urls.id` remains the primary key. Exact URL uniqueness applies to all rows; normalized-domain uniqueness applies only to rows with `discovery_source = 'crawl_external'`. Serper and other explicit source rows retain independent URL identity.
- **Conflict resolution:** Any older wording or implementation that either (a) prioritizes arbitrary URL paths ahead of an available base-domain seed, or (b) follows external-domain links inside the current domain's crawl, is superseded by this section. External-domain discovery and independent queuing must remain enabled.
- **Status:** CTO APPROVED FOR IMPLEMENTATION (2027-01-02). Migration, crawler implementation, regression tests, and production verification are tracked against this contract.

## 5. Data, pipeline, and enrichment requirements

- **Primary discovery source:** Read-only connector to `trustedg_alpha-marketing-saas.clients` (~3.18M rows). Never mutate the source dataset or its schema. Track consumption, leases, and retries in LeadPulse-owned storage (`client_record_claims`).
- **Claiming & seeding:** Claim records using bucketed selection and transactional `FOR UPDATE SKIP LOCKED` leases; avoid full-table `ORDER BY RANDOM()`. Normalize and enqueue a valid source website directly at `hop_depth = 0` before optional Serper queries, honoring `skip_serper_if_website_exists` vs. `run_both`. Support manual keyword (`keyword_campaigns`) and bulk-URL fallback seeding.
- **Ingestion & extraction:** Continuous Crawlee daemon (`CheerioCrawler` + in-memory queue storage to avoid inode exhaustion), HTML parsing (including Cloudflare `data-cfemail` XOR hex and `[at]`/`[dot]` decoding), and `worker_threads` pool extraction for PDF, XLSX, and CSV documents up to 15 MB. Enforce SSRF protections for private, loopback, link-local, and metadata IPs, including redirects and DNS resolution.
- **Scrubbing & verification:** Local syntax/disposable/trap-prefix scrubbing and DNS MX checks (`dns/promises`). Reacher is **optional/configurable** in the v2.2 spec, and **enabled** (`REACHER_ENABLED=true`) for the single-VPS MVP per the handoff pack, with graceful fallback on port-25 blocks/greylisting to Listmonk + `reply-poller`.
- **Enrichment (SearXNG + smolagents):** Self-hosted FastAPI + `smolagents` microservice (`127.0.0.1:8090/enrich`) over local SearXNG JSON (`127.0.0.1:8080/search`), with zero per-lead SaaS fees.
  - Domain-level deduplication for company profiles and free-webmail bypass.
  - Exact-email lookup first before any disambiguated fallback.
  - Both `valid` and `catch_all` verified leads are eligible for enrichment. Catch-all classification must remain `catch_all` after enrichment; enrichment must not promote it to `valid`.
  - Dynamic admin-controlled parameters in `system_settings` (no hardcoded ceilings): `enrichment_concurrency`, `enrichment_min_delay_seconds`, `enrichment_max_jitter_seconds`, `enrichment_daily_request_cap` (`0` = unlimited admin override), `enrichment_searxng_engines`, `enrichment_retry_limit`, and `enrichment_timeout_seconds`.
  - Configurable LLM synthesis (local Ollama default, e.g., `qwen2.5:7b`, with optional low-cost providers such as `gemini_flash_lite` or `gpt_4o_mini`).
  - Automated `settings.yml` sync & soft reload via `execFile` (no shell interpolation), with `NO_PROXY=127.0.0.1,localhost,searxng,postgres` (plus `reacher` where applicable) so `httpx.AsyncClient(..., trust_env=True)` keeps local traffic unproxied.
- **Campaign sync & multi-sender relay:** Two independent Listmonk subscriber workers are mandatory: (1) configured external read-only MariaDB/PostgreSQL source connector → Listmonk, capped at 2,000 successful source records per calendar day; (2) local `extracted_emails` records with status `valid` or `enriched` → Listmonk, capped at 2,500 successful lead records per calendar day. Both use batches of 100, separate source-specific sync ledgers, daily usage counters, idempotency, leases, bounded retries/dead-letter handling, and independent worker processes. Both check email/domain suppression before subscriber upsert and assign eligible subscribers to `General` plus their normalized country list; missing private lists are created through the Listmonk API. Remote source records are read-only and use the configured `source_field_mapping`. Existing disabled, blocklisted, or unsubscribed subscribers must never be reactivated. MVP sender transports are `custom_smtp` (Google App Passwords) and `google_apps_script` (Web App relay); `microsoft_oauth` and `gmail_oauth` are deferred post-MVP. Rolling 24-hour per-sender quotas (`sender_send_logs`), jitter pacing, and SMTP `451` defer when exhausted.
- **Suppression & POPIA:** Enforce suppression before seed creation and transactionally inside the same transaction as quota reservation immediately before dispatch. Propagate opt-outs, hard bounces, complaints, and erasure requests to `suppression_list`, Listmonk, and lead status with audit timestamps/reasons.
- **Recovery:** Durable leases, stale lock reaper, bounded retries, exponential backoff, dead-letter handling, and crash-safe duplicate prevention.

## 6. Security and privacy baseline

- Central parent-domain authentication; use secure `HttpOnly` cookies scoped to `.leadspulse.uk` and protect all dashboard APIs (unauthenticated API calls return `401`). First-run `/setup` locks once the first admin exists.
- Encrypt stored source/sender/API credentials using AES-256-GCM (`MASTER_ENCRYPTION_KEY`) with key-version support; mask/redact on read and never log secrets or raw PII.
- Restrict PM2 controls to explicit process/action allowlists using `execFile` (no shell interpolation).
- Keep PostgreSQL, SMTP relay, Listmonk, SearXNG, smolagents, and Reacher private/loopback; Nginx HTTPS ingress only (ports 80/443).
- Preserve POPIA suppression, unsubscribe, erasure, and audit requirements.

## 7. Production and engineering governance

- Separate staging/development databases are forbidden; CI may use only an ephemeral runner-scoped PostgreSQL service.
- Approved PR merge into GitHub `main` triggers production deployment immediately.
- **Production release retention (CTO-approved, 2027-01-01):** after the new release passes the production health check and PM2 state is saved, retain the active release, the previous known-good release, and the four most recently deployed other release directories (six total). If no previous release exists, retain the five most recent alternatives. Never prune the active release, a release used by a running process, or a release referenced by an external symlink. Preserve rollback capability; if a candidate cannot be proven unused, leave it in place and report the retention skip. Release pruning must not run before successful activation/health verification and must not touch application data, backups, databases, or container storage.
- GitHub is the source of truth for code and releases. Build and verify one pipeline stage at a time with migrations, TypeScript compilation, tests, and live acceptance evidence.

## 8. Server and repository baseline (read-only audit 2026-12-28)

- Hosting root: `/var/www/leadpulse_uk_usr/data/www/leadspulse.uk` (legacy path identifier; canonical domain is `leadspulse.uk`).
- Intended application directories: `/opt/leadpulse` and `/opt/campaign-engine`.
- Runtime verified installed: Node.js v22.24.0, Docker 29.1.3, Docker Compose v2.40.3, PM2 7.1.4.
- PostgreSQL cluster `17/main` is online on port `5432`. Databases present: `leadpulse_uk` (owner `postgres`), `postgres`, and `template1`. Only non-system schema found: `public` in `leadpulse_uk`. Login role `leadpulse_uk` (non-superuser) and `leadpulse_uk_grp` (no login) exist.
- Docker Engine 29.1.3 is installed; audit found zero containers and zero Docker volumes.
- `/opt/leadpulse` contains only `.git`, `README.md`, `LEADPULSE_SOURCE_OF_TRUTH.md`, and `AGENT_INSTRUCTIONS.md`. `/opt/campaign-engine` is absent.
- `pm2 list` returned no managed applications.

### 8.1 Verified production runtime snapshot — 2027-01-02
This snapshot supersedes the 2026-12-28 observations above where they differ; it records observed runtime, not a change to the approved architecture.
- Host: Ubuntu 22.04.5 LTS, 4 vCPU, approximately 8 GiB RAM; approximately 61 GiB free on `/` at the latest measurement.
- Active release pointer at audit completion: `/opt/leadpulse/current` → `/opt/leadpulse/releases/40ae398a571cad4d1eb20f77cb66a707bbb52045`.
- PM2: `web-dashboard`, `sender-relay`, `reply-poller`, `crawlee-daemon`, `enrich-worker`, `listmonk-local-sync`, and `listmonk-remote-sync` observed online after deployment rollback/recovery.
- Docker: Listmonk, SearXNG, smolagents enrichment, and Reacher containers observed running; their application ports remain loopback/private.
- PostgreSQL 17.12: one application database `leadpulse_uk`; schemas `public` and `listmonk` observed. `postgres` is the PostgreSQL system database, not a second LeadPulse application database.
- HTTP: main portal and `/api/health` returned 200. Direct-origin campaign routing returned 200, while the Cloudflare-fronted campaign hostname returned 404. Staging origin returned 502 because its configured upstream `127.0.0.1:8899` had no listening service. Do not change DNS, FASTPANEL/Nginx, or create a staging database without the required access/CTO decision.
- The production database migration ledger records `018_admin_junk_blacklists.sql`; the new global seed-URL uniqueness migration was not applied during this audit.
- FASTPANEL, Nginx, Apache, PHP-FPM, Exim, Dovecot, ProFTPD, PostgreSQL, MySQL, Fail2ban, and existing unrelated hosted sites/mail services are protected infrastructure.

## 9. Resolved decisions, reconciled drift, and remaining engineering gates

### 9.7 Admin-managed junk blacklists — CTO decision, 2027-01-01
- Admins manage independent email-prefix and domain blacklist tables from Leads Explorer; each lead row has one-click prefix and domain actions.
- Rules support exact matching plus `*` (any sequence) and `?` (one character) wildcards, case-insensitively. Prefix rules match the local part before `@` across all domains.
- Domain shortcut `.gov` normalizes to `*.gov` and matches a domain with a `gov` label and any country suffix, including `company.gov`, `company.gov.uk`, and `company.gov.ca`; it does not match `companygov.com`. Other domain patterns use label-aware glob matching, e.g. `*.example.com` for subdomains and `*.gov.*` for country-suffixed government domains.
- Creating a rule immediately marks all matching existing non-suppressed local leads `junk`, clears active processing leases, and records the matching rule/reason. Future leads are checked before verification/enrichment and again before local/remote Listmonk sync. The external source database remains read-only; matching external records are skipped in the remote sync ledger with the blacklist reason.
- Disabling or deleting a rule affects future matching only; previously marked `junk` records are not automatically restored. Suppression state is never overwritten by a blacklist rule.

### 9.6 Dual-source Listmonk subscriber sync — CTO decision, 2027-01-01
- Remote source worker daily quota: 2,000 successful source records.
- Local LeadPulse worker daily quota: 2,500 successful `valid`/`enriched` lead records.
- Batch size: 100 records per worker batch.
- Workers remain independent in execution, locking, ledgers, retries and daily quota accounting; only shared Listmonk/country/suppression utilities are common.
- General is the all-country subscriber list. Every country-known eligible subscriber also belongs to its normalized country list.
- Country values are normalized before list lookup; source records with no country belong to General only.
- The external source remains read-only. Source field mapping is read from the configured connector.
- Deployment must apply migration 017 and register both PM2 processes. Production activation is subject to the existing CI and release health-check workflow.

### 9.1 Database topology — latest CTO decision
- **One persistent application database:** `leadpulse_uk` on the existing PostgreSQL 17 instance. LeadPulse tables remain in `public`; Listmonk tables use the isolated `listmonk` schema and a least-privilege role in the same database.
- `DATABASE_URL` is the canonical application connection. No `listmonk` logical database, second PostgreSQL instance, Listmonk database container/volume, remote campaign database, or persistent staging/development database may be provisioned.
- The remote source connector is read-only and remains external; its records are synchronised into the single production application database through the approved workers.

### 9.2 Source database engine
- Verify the external read-only source connector (`trustedg_alpha-marketing-saas.clients`) and introspect columns via panel settings before enabling discovery; do not infer its engine from local MySQL.

### 9.3 PM2 process contract — audit decision, 2026-12-28
- Do not adopt either draft `ecosystem.config.js` blindly. Reconcile against verified built artifacts:
  - Dashboard name: `web-dashboard` vs. `leadpulse-web`
  - Crawler script: `dist/workers/daemon.js` vs. `dist/workers/crawleeDaemon.js`
  - Memory caps: crawler `2G` vs. `1500M`; enrich-worker `512M` vs. `768M`
  - Reply-poller path: `dist/workers/replyPoller.js` vs. `dist/replyPoller.js`

### 9.4 Cross-document DDL & config drift to reconcile when authoring migrations
- `client_record_claims.random_bucket`: spec/notebook comment says `0..1023` (`SMALLINT`) vs. handoff DDL `CHECK (random_bucket BETWEEN 0 AND 999)` (`INT`).
- `extracted_emails`: spec uses `UNIQUE (email, domain)` and `employee_count VARCHAR(100)` vs. handoff DDL `email UNIQUE` and `employee_count INT`.
- `system_settings`: spec/notebook defaults (`filter_role_based_emails = FALSE`, `enrichment_concurrency = 2`, `enrichment_min_delay_seconds = 10`, `enrichment_daily_request_cap = 2000`, `enrichment_timeout_seconds = 5`) differ from handoff DDL (`TRUE`, `4`, `1.5`, `5000`, `25`).
- `sender-relay` reference code: audit and harden transaction boundaries (`selectEligibleSender` / `recordSenderDispatch`), pre-dispatch suppression check, and `CAMPAIGN_DATABASE_URL` / `DATABASE_URL` consistency before production use.

### 9.5 Other mandatory engineering gates
- Single-VPS MVP only (no multi-node/subdomain wiring).
- Sender-relay transactional & concurrency review before production use.
- Validate `campaign.leadspulse.uk` `auth_request` and Listmonk session/cookie behavior before declaring the portal route complete.
- CI integration tests may only use an ephemeral runner-scoped PostgreSQL service (`leadpulse_ci`).
- No database provisioning, migration, container startup, PM2 creation, or production deployment is authorized by documentation updates alone.

## 10. Source documents and living Markdown references

1. **Technical Specification v2.2** — [`docs/TECHNICAL_SPECIFICATION_V2.2.md`](docs/TECHNICAL_SPECIFICATION_V2.2.md) (living baseline; original Google Doc / PDF remains immutable reference).
2. **Engineering Handoff Pack v2.2** — [`docs/ENGINEERING_HANDOFF_V2.2.md`](docs/ENGINEERING_HANDOFF_V2.2.md) (living handoff tracker; original Google Doc / PDF remains immutable reference).
3. **Agent Instructions** — [`AGENT_INSTRUCTIONS.md`](AGENT_INSTRUCTIONS.md) (mandatory operating rules and escalation gates).

**Maintenance rule:** Use status values `NOT STARTED`, `IN PROGRESS`, `IMPLEMENTED`, `VERIFIED`, `BLOCKED`, and `SUPERSEDED` with PR/commit, code, migration, and test evidence.
