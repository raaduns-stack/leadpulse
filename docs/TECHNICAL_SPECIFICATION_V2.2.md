# LeadPulse (CrawlForge) — Technical Specification v2.2

> **Status:** Living engineering baseline — update as implementation proceeds.  
> **Source:** `Engineering specification for LeadPulse (CrawlForge).pdf`, Technical Specification v2.2.  
> **Purpose:** Markdown working copy for requirements traceability, implementation evidence and controlled amendments.  
> **Authority:** Latest explicit CTO decisions and `LEADPULSE_SOURCE_OF_TRUTH.md` supersede conflicting requirements. This file does not silently amend the original v2.2 baseline.

## Document control

| Field | Value |
|---|---|
| Baseline version | 2.2 |
| Lifecycle | ACTIVE — maintained alongside code |
| Requirement status values | NOT STARTED, IN PROGRESS, IMPLEMENTED, VERIFIED, BLOCKED, SUPERSEDED |
| Status evidence | PR/commit, code path, migration, test and verification date |
| Original PDF | `Engineering specification for LeadPulse (CrawlForge).pdf` |

## Change protocol

- Preserve baseline requirements; record changes and rationale in the relevant section.
- `IMPLEMENTED` requires a code path and merged PR/commit reference.
- `VERIFIED` requires passing tests or acceptance evidence, not merely code presence.
- Mark unresolved dependencies `BLOCKED` and identify the required CTO decision.
- Mark superseded requirements with the replacement decision and its date; do not erase history.
- Keep this document and the handoff Markdown synchronized with actual implementation.
- The original PDF remains the immutable v2.2 reference; verify diagrams, complex tables and code blocks against it.

## Implementation status register

| Specification area | Current status | Evidence / implementation reference | Last reviewed |
|---|---|---|---|
| Product scope and MVP boundaries | NOT STARTED / UNVERIFIED | — | — |
| Stage 0 — record-driven discovery and fallbacks | NOT STARTED / UNVERIFIED | — | — |
| Stage 1 — continuous ingestion and crawling | NOT STARTED / UNVERIFIED | — | — |
| Stage 2 — extraction, scrubbing, verification and enrichment | NOT STARTED / UNVERIFIED | — | — |
| Stage 3 — lead management, filtering, export and suppression | NOT STARTED / UNVERIFIED | — | — |
| Stage 4 — campaign sync, multi-sender dispatch and feedback | NOT STARTED / UNVERIFIED | — | — |
| Dashboard, setup wizard and settings | NOT STARTED / UNVERIFIED | — | — |
| PostgreSQL schemas and migrations | BLOCKED — topology/compatibility gates | See source-of-truth decision log | — |
| Security, authentication, privacy and POPIA | NOT STARTED / UNVERIFIED | — | — |
| Deployment, PM2 and acceptance gates | BLOCKED — actual app artifacts absent at last audit | See source-of-truth audit | — |

---

## 1. Executive summary and objective

Build LeadPulse v2 (internal crawler-engine codename: CrawlForge), a self-hosted, continuous B2B lead discovery, extraction, scrubbing, verification, enrichment and outbound-campaign platform. The baseline technology stack is Ubuntu Linux, Node.js/TypeScript, Crawlee, PostgreSQL, a Next.js/React web control dashboard, and a self-hosted campaign engine based on Listmonk plus a custom multi-sender relay.

The specification separates Lead Discovery & Ingestion (`/opt/leadpulse/`) from Campaign Execution (`/opt/campaign-engine/`) into independently upgradeable components, unified by shared authentication and navigation. The CTO-approved current URL contract is same-domain paths: `/`, `/main`, and `/campaigns`; this supersedes earlier subdomain examples.

### 1.1 V2.2 MVP scope and alignment

- Preserve clean discovery/campaign component separation.
- Prioritize the approximately 3.18-million-row `trustedg_alpha-marketing-saas.clients` source dataset through a read-only connector and LeadPulse-owned consumption ledger.
- Crawl normalized record websites directly before optional search fallback, according to administrator-authored Serper rules.
- Keep Reacher SMTP verification optional/configurable; the handoff pack selects it for the single-VPS MVP.
- MVP sender integrations: Google App Passwords (`custom_smtp`) and Google Apps Script Web Apps (`google_apps_script`). Microsoft 365 OAuth2 and BYO Gmail OAuth2 are deferred.
- Multi-tenancy, billing, paid SaaS enrichment/verification, multi-VPS clustering, BI dashboards and complex CRM pipelines are out of MVP scope.
- Native enrichment uses self-hosted SearXNG and smolagents.
- Single-VPS sizing guidance: up to 8 vCPU, 16 GB RAM and 100+ GB NVMe for the co-located services described in the baseline.

**Implementation notes / evidence:**  
- Status: NOT STARTED / UNVERIFIED  
- Code / PR: —  
- Tests / acceptance: —  
- Last reviewed: —

## 2. System architecture

The platform is organized into six decoupled stages:

1. Stage 0 — record-driven discovery queue with keyword and bulk-URL fallback (`seedDiscovery.ts`).
2. Stage 1 — continuous ingestion daemon (`crawlee-daemon`).
3. Stage 2 — extraction, scrubbing, verification and enrichment.
4. Stage 3 — lead management, filtering, export and suppression.
5. Stage 4 — campaign synchronization, throttled multi-sender execution and feedback.
6. Recovery/operations — durable leases, retries, duplicate prevention, health and process supervision.

### 2.1 Stage 0 — primary record source and queue

- Primary source: read-only connector to `trustedg_alpha-marketing-saas.clients`; never mutate the source table or schema.
- Connector configuration is panel-managed: engine, host, port, database, table, read-only credentials, SSL mode and dynamic field mapping.
- Store source credentials encrypted at rest using AES-256-GCM.
- Introspect source columns and map source fields dynamically; do not hardcode assumptions about the external database engine.
- Track consumption in LeadPulse-owned `client_record_claims` with random buckets, status, lease owner/expiry, consumed timestamp, retries and error state.
- Use bucketed record selection and transactional `FOR UPDATE SKIP LOCKED`; do not repeatedly run full-table `ORDER BY RANDOM()`.
- Check email/domain suppression before seeding.
- Normalize and enqueue a valid record website at hop depth zero before optional Serper queries, honoring the administrator's `skip_serper_if_website_exists` / `run_both` choice.
- Support ordered administrator-authored `serper_query_rules`, record tokens, conditions, stop-on-match, per-record query limits, hop depth, search options, allow/block lists and daily caps.
- Pause safely on HTTP 429 or quota errors.
- Serper.dev is an optional secondary fallback, not the enrichment engine.
- Support manual keyword campaigns and bulk URL injection; preserve exact organic result URLs as well as normalized root origins.
- Apply suppression before all seed insertion paths.

**Status:** NOT STARTED / UNVERIFIED  
**Code / PR / tests:** —

### 2.2 Stage 1 — continuous ingestion

- Continuous Crawlee daemon supervised by PM2.
- Baseline calls for concurrent HTTP workers using CheerioCrawler and queue-backed processing.
- Respect configured concurrency, timeouts, retry bounds, leases and shutdown behavior.
- Crawl only after URL normalization and SSRF checks.
- Process and recover pending/expired queue work without duplicate processing.

**Status:** NOT STARTED / UNVERIFIED  
**Code / PR / tests:** —

### 2.3 Stage 2 — extraction, scrubbing, verification and enrichment

- Extract contact/company information from supported web content and documents.
- Handle supported PDF, XLSX and CSV extraction paths as specified.
- Scrub junk, malformed and disposable email addresses; perform local MX checks.
- Reacher is optional/configurable, with MVP enablement described in the handoff.
- Enrich using self-hosted SearXNG plus smolagents; configure engines, concurrency, delays/jitter, request caps, retries and timeouts.
- Keep enrichment costs and external SaaS dependencies out of the MVP path.
- Protect workers with bounded retries, durable state and dead-letter handling.

**Status:** NOT STARTED / UNVERIFIED  
**Code / PR / tests:** —

### 2.4 Stage 3 — leads, filtering, export and suppression

- Maintain normalized lead/company records and processing state in LeadPulse-owned PostgreSQL storage.
- Provide filtering and export workflows, including push-to-campaign operations.
- Apply suppression by email and domain before seeding and immediately before dispatch.
- Preserve opt-out, hard-bounce and erasure state with reason and timestamp.
- Ensure synchronization and retries are idempotent.

**Status:** NOT STARTED / UNVERIFIED  
**Code / PR / tests:** —

### 2.5 Stage 4 — campaign execution and feedback

- Use Listmonk as campaign engine with a custom LeadPulse theme and custom multi-sender relay.
- Support MVP sender providers `custom_smtp` (Google App Password) and `google_apps_script`.
- Throttle dispatch per sender and enforce quotas.
- Synchronize subscribers idempotently.
- Reply poller processes replies, bounces and unsubscribe feedback.
- Suppression must be checked transactionally immediately before dispatch authorization.
- Sender quota reservation, suppression decision and dispatch authorization must share a safe transaction boundary.
- Recover safely from crashes and prevent duplicate sends.

**Status:** BLOCKED — Listmonk compatibility and implementation gates  
**Code / PR / tests:** —

### 2.6 Mandatory technical corrections / hardening

Treat the specification's mandatory technical corrections as acceptance requirements, not optional enhancements. Verify implementation against the original PDF section 2.1 before closing this gate.

**Status:** NOT STARTED / UNVERIFIED  
**Evidence:** —

### 2.7 Automated proxy rotation for SearXNG and smolagents

The specification includes proxy-rotation behavior for enrichment/search traffic. Implement only with explicit configuration, safe secret handling, bounded retry behavior and observability; verify detailed rules against the original PDF section 2.2.

**Status:** NOT STARTED / UNVERIFIED  
**Evidence:** —

## 3. Infrastructure and Ubuntu environment

The baseline defines a single-host Ubuntu deployment with Node.js/TypeScript, PostgreSQL, PM2, Docker/Compose, Nginx ingress and private service networking. The confirmed production host is Ubuntu 22.04.5 LTS with FASTPANEL; preserve all unrelated hosted services and mail infrastructure.

Expected component paths:
- `/opt/leadpulse` — discovery, workers, dashboard, migrations and shared libraries.
- `/opt/campaign-engine` — Listmonk configuration/theme, sender relay and reply poller.

Expected service ports in the source specification include dashboard 3000, Listmonk 9000, SearXNG 8080, smolagents 8090, Reacher 8085 and sender relay 2525. These are target contracts, not proof that services are deployed. Keep them loopback/private; Nginx is the public ingress.

**Status:** BLOCKED — application artifacts and compatibility checks  
**Evidence:** —

## 4. Database schemas

The technical specification defines LeadPulse-owned schemas/tables for discovery, queues, leads, suppression, configuration, users, campaign integration and operational state. Detailed source DDL remains in the immutable v2.2 PDF references. The reconciled proposal is [PostgreSQL Consolidated Schema Contract](POSTGRESQL_CONSOLIDATED_SCHEMA_CONTRACT.md); it records field-level conflicts and proposed canonical resolutions without authorizing executable migrations. The companion [Engineering Handoff Pack](ENGINEERING_HANDOFF_V2.2.md) remains the implementation handoff.

### 4.1 Local Node tables

The source specification describes local Node/LeadPulse tables, including queue and claim state. Maintain schema changes through versioned migrations; do not mutate the external source dataset.

**Database topology override:** CTO selected exactly one PostgreSQL instance and one persistent application database. No separate Listmonk database/container/volume, remote campaign database, staging database or development database. Component schemas are permissible only after Listmonk compatibility and least-privilege grants are proven. See `LEADPULSE_SOURCE_OF_TRUTH.md`.

**Status:** BLOCKED — consolidated contract review and Listmonk compatibility/permission design  
**Contract:** [POSTGRESQL_CONSOLIDATED_SCHEMA_CONTRACT.md](POSTGRESQL_CONSOLIDATED_SCHEMA_CONTRACT.md)  
**Migration IDs / PR:** None; documentation-only reconciliation.

## 5. Repository structure

The intended repository and deployment structure keeps discovery/dashboard and campaign execution independently maintainable. Keep source, migrations, workers, tests, runtime configuration and documentation version-controlled. Do not create PM2 contracts until real build entrypoints exist and have been audited.

**Status:** NOT STARTED / UNVERIFIED  
**Evidence:** —

## 6. Campaign portal and multi-sender relay

### 6.1 Listmonk base

Listmonk is the campaign engine. Use the selected version only after proving it supports the CTO's one-database topology and the required schema/object isolation.

### 6.2 Multi-sender and throttling relay

Implement true multi-sender selection, per-sender quotas and safe dispatch. Do not copy sample code that releases locks early, uses pool-level `BEGIN` rather than a checked-out client, assumes one sender, or contains placeholder decryption.

### 6.3 Unified authentication

Use the central parent-domain login/session model and secure HttpOnly cookies. Current routes are `/main` and `/campaigns` on `leadpulse.uk`; verify cookie scope, redirects and session behavior across both applications.

### 6.4 DNS authentication and deliverability

Implement the DNS authentication and deliverability requirements from the original specification; track actual DNS records and verification evidence separately. Do not claim a sender domain is authenticated without live checks.

### 6.5 Two-way POPIA bounce and unsubscribe sync

Synchronize bounce, reply and unsubscribe signals into central suppression and lead status. Preserve audit reason/time and propagate opt-outs to Listmonk before any subsequent send.

**Status:** BLOCKED — campaign engine compatibility and relay implementation  
**Evidence:** —

## 7. Deployment and process management

### 7.1 PM2 configuration

The source contains a PM2 draft, but CTO decision is to audit actual implementation first. At last audit there were no deployed application artifacts or PM2-managed processes. Do not select draft names, script paths or memory caps until built entrypoints exist. Final configuration must be version-controlled and match verified artifacts.

### 7.2 Operational checklist

Use the original PDF's operational checklist as a release gate. Record actual command output, service health, resource limits, logs and rollback evidence.

### 7.3 Stage-gated development and MVP acceptance

Do not progress to the next pipeline stage until the current stage has migrations, typecheck/build, unit/integration tests and live end-to-end acceptance evidence. Use a production backup and rollback plan for approved production migrations. No deployment is authorized by a documentation-only change.

**Status:** BLOCKED — application implementation not yet present  
**Evidence:** —

## 8. UI and settings reference implementations

The original specification includes starter UI and settings reference material, including:
- Discovery/keyword/bulk URL controls and Serper query-rule management.
- Campaign/export/POPIA suppression workflows.
- Source connector setup, dynamic field mapping, credentials and crawler settings.
- Setup wizard and user administration.
- LeadPulse token mapping for company, website, email, first/last name, title, industry, location and country.
- Self-hosted SearXNG and smolagents enrichment settings.

Treat starter UI code as a reference, not a completed production implementation. Verify authorization, validation, secret redaction and server-side enforcement.

**Status:** NOT STARTED / UNVERIFIED  
**Evidence:** —

## 9. Appendices and reference implementations

The source PDF includes an appendix covering the Stage 2A/2B enrichment worker, smolagents/SearXNG sidecar, SearXNG settings synchronization and deployment/runtime wiring. Review the original code and configuration blocks before implementation. Treat examples as reference material requiring security, concurrency and operational review.

**Status:** NOT STARTED / UNVERIFIED  
**Evidence:** —

## 10. CTO decision log and deviations

| Date | Decision / deviation | Affected baseline | Implementation action |
|---|---|---|---|
| 2026-12-28 | Same-domain portal paths `/`, `/main`, `/campaigns` supersede subdomain examples | Sections 1, 6 | Implement and test Nginx/path-prefix and session behavior |
| 2026-12-28 | Exactly one PostgreSQL instance and one persistent application database (Option A) | Database and Docker examples | Prove Listmonk schema compatibility before provisioning or migrations |
| 2026-12-28 | PM2 contract deferred until actual application/worker artifacts exist | Section 7.1 | Audit built entrypoints before freezing ecosystem config |
| 2026-12-28 | No separate staging/development database | CI and environment guidance | CI may use only ephemeral runner-scoped test PostgreSQL, never persistent application data |

For any new conflict, stop and record options for CTO direction. Do not silently alter the historical baseline.

## 11. Requirement update template

Copy this block into the relevant section when implementation begins:

```text
Requirement:
Status: NOT STARTED | IN PROGRESS | IMPLEMENTED | VERIFIED | BLOCKED | SUPERSEDED
Code path:
Migration:
PR / commit:
Tests:
Acceptance evidence:
Blocker / CTO decision:
Last reviewed:
```

---
**Source fidelity note:** This Markdown file is a maintained engineering baseline and navigation/traceability layer, not a page-perfect reproduction of the supplied PDF. Consult the original PDF for exact DDL, configuration, API contracts, diagrams and code listings. Add any requirement-level detail from the PDF to the relevant section before implementation.
