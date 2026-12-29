# LeadPulse (CrawlForge) — Engineering Handoff Pack v2.2

> **Status:** Living implementation handoff — update as implementation proceeds.  
> **Source:** `LeadPulse (CrawlForge) - Engineering Handoff Pack v2.2.pdf`.  
> **Purpose:** Track service contracts, schema/migration decisions, runtime configuration, sidecars and operational acceptance.  
> **Authority:** Latest explicit CTO decisions and `LEADPULSE_SOURCE_OF_TRUTH.md` supersede conflicting examples in this historical handoff.

## Document control

| Field | Value |
|---|---|
| Baseline version | 2.2 |
| Lifecycle | ACTIVE — maintained alongside code |
| Status values | NOT STARTED, IN PROGRESS, IMPLEMENTED, VERIFIED, BLOCKED, SUPERSEDED |
| Evidence required | PR/commit, code/config path, migration, tests and verification date |
| Original PDF | `LeadPulse (CrawlForge) - Engineering Handoff Pack v2.2.pdf` |

## Change protocol

- Update this file as service contracts and implementation details become real.
- Do not mark a service `IMPLEMENTED` without a code/config PR reference.
- Do not mark a service `VERIFIED` without test/acceptance evidence.
- Keep credentials and secret values out of this document; document variable names only.
- Preserve historical v2.2 behavior and record CTO-approved deviations in the source-of-truth decision log.
- Verify exact DDL, environment variables, API payloads and code snippets against the original PDF before implementation.

## Handoff status register

| Workstream | Current status | Evidence / reference | Last reviewed |
|---|---|---|---|
| PostgreSQL schema/migrations | BLOCKED — single-DB Listmonk compatibility gate | — | — |
| Runtime environment contract | NOT STARTED / UNVERIFIED | — | — |
| Docker Compose sidecars | BLOCKED — no containers authorized before compatibility checks | — | — |
| Service-to-service API contracts | NOT STARTED / UNVERIFIED | — | — |
| Security and POPIA hardening | NOT STARTED / UNVERIFIED | — | — |
| PM2 process configuration | BLOCKED — audit actual artifacts first | — | — |
| Operational acceptance | NOT STARTED / UNVERIFIED | — | — |

---

## 1. Complete PostgreSQL schema and migrations

The handoff supplies consolidated DDL intended for versioned migrations under `/opt/leadpulse/migrations/`. Its schema definitions cover the discovery queue, record claims, seed URLs, lead/contact data, users, suppression, campaign integration and related operational state.

### 1.1 Discovery and lead schema areas

The handoff DDL includes, among others:
- `keyword_campaigns` — manual keyword campaign scheduling and run state.
- `serper_query_rules` — administrator-authored search templates, conditions, options and daily caps.
- `client_record_claims` — source-record claim/lease state, bucket, retries and errors.
- `seed_urls` — discovered URL, domain, source record, campaign, hop depth, queue state and retry metadata.
- Additional lead, user, suppression and campaign-related objects described in the original DDL.

**Important:** the handoff DDL is one historical input, not an independently executable schema authority. Reconcile every conflicting type, constraint, default, index and foreign key against [POSTGRESQL_CONSOLIDATED_SCHEMA_CONTRACT.md](POSTGRESQL_CONSOLIDATED_SCHEMA_CONTRACT.md) and the immutable PDFs. No migration may be authored/executed until the proposed canonical choices and Listmonk compatibility gate are approved.

### 1.2 Database topology — CTO override

CTO selected Option A on 2026-12-28:
- Exactly one PostgreSQL instance and one persistent application database.
- Use existing host PostgreSQL 17 cluster as the target instance.
- Do not create the handoff's separate `listmonk-db` PostgreSQL 16 container or `listmonk_pgdata` volume.
- No second logical application database, remote campaign database, staging database or development database.
- `DATABASE_URL` is the canonical LeadPulse connection.
- `CAMPAIGN_DATABASE_URL`, if retained, must resolve to the same PostgreSQL instance and same database.
- `REMOTE_CAMPAIGN_DATABASE_URL` is not part of the MVP runtime contract.
- Schema/role/grant/migration ownership remains unfrozen until Listmonk compatibility and least-privilege design are proven.
- If Listmonk cannot isolate its objects in the single approved database, stop and return to the CTO; do not bypass Option A.

**Status:** BLOCKED — consolidated contract review and Listmonk compatibility/permission design  
**Contract:** [POSTGRESQL_CONSOLIDATED_SCHEMA_CONTRACT.md](POSTGRESQL_CONSOLIDATED_SCHEMA_CONTRACT.md)  
**Migration IDs / PR:** None; documentation-only reconciliation.

## 2. Runtime configuration and PM2

The handoff contains runtime configuration examples for application workers and services. Treat these as drafts until checked against actual source and built artifacts.

### 2.1 PM2 process contract

CTO decision: audit actual implementation first. At the last read-only audit, no application source, PM2 ecosystem config or PM2-managed applications existed in the inspected production paths. Known draft differences include:
- Dashboard process name: `web-dashboard` versus `leadpulse-web`.
- Crawler entrypoint: `dist/workers/daemon.js` versus `dist/workers/crawleeDaemon.js`.
- Crawler memory cap: `2G` versus `1500M`.
- Enrichment memory cap: `512M` versus `768M`.
- Reply-poller path differences.

Do not choose between these examples until source files and build outputs exist. Final contract must be one version-controlled `ecosystem.config.js` consistent with verified entrypoints and resource behavior.

**Status:** BLOCKED — implementation artifacts absent at last audit  
**Evidence:** —

## 3. Environment contract (.env.example)

The handoff defines environment-variable contracts for application/database connectivity, service URLs, sender integrations, credentials, encryption, API authentication and sidecar configuration.

Rules:
- Commit variable names and safe non-secret placeholders only.
- Never commit actual credentials, tokens, passwords, private keys or connection strings.
- Use protected GitHub Actions secrets and root-/service-owned server environment files.
- Validate required variables at startup; fail closed when required secrets/configuration are absent.
- Redact secret values and personal data from logs and API responses.
- Keep the one-database topology described above; do not add environment variables that silently point to a second persistent database.

**Status:** NOT STARTED / UNVERIFIED  
**Evidence:** —

## 4. Docker Compose sidecars

The handoff describes Docker Compose services for the campaign engine and enrichment/verification sidecars. The intended topology is a single VPS with private networking and Nginx as the only public web ingress.

Expected service contracts from the source specification/handoff include:
- Listmonk on internal port 9000.
- SearXNG on internal port 8080.
- smolagents on internal port 8090.
- Reacher on internal port 8085.
- Sender relay on internal port 2525.
- Dashboard on internal port 3000.

Keep services bound to loopback/private Docker networking. Do not expose PostgreSQL, Listmonk, SearXNG, smolagents, Reacher or the SMTP relay directly to the public internet.

**Database override:** Compose must not create a PostgreSQL container or persistent database volume. This specifically supersedes the handoff's earlier `listmonk-db` sidecar example.

**Status:** BLOCKED — no containers/volumes at last audit; compatibility checks first  
**Compose path / PR:** —

## 5. Service-to-service API contracts

The handoff includes an interface table defining service operations, HTTP methods/endpoints, authentication and payload expectations. The original PDF is authoritative for exact endpoint paths, request/response fields and authentication details.

Track each contract before implementation:

| Contract | Status | Code / test reference |
|---|---|---|
| Dashboard to LeadPulse API | NOT STARTED / UNVERIFIED | — |
| LeadPulse to Listmonk subscriber API | NOT STARTED / UNVERIFIED | — |
| Sender relay dispatch interface | NOT STARTED / UNVERIFIED | — |
| Reply/bounce/unsubscribe poller | NOT STARTED / UNVERIFIED | — |
| SearXNG and smolagents enrichment interface | NOT STARTED / UNVERIFIED | — |
| Reacher verification interface | NOT STARTED / UNVERIFIED | — |

Authentication must be service-appropriate and secrets must never appear in logs. Make synchronization idempotent and handle timeouts, retries and partial failures.

## 6. Security and POPIA hardening

Implement and verify:
- AES-256-GCM encryption at rest for source and sender credentials.
- Secure key management; no keys or secrets in Git.
- Central authentication and authorization, secure HttpOnly session cookies and protected APIs.
- SSRF protection for private, loopback, link-local and metadata addresses, including redirects and DNS rebinding.
- Read-only access to the external source database; no source table/schema mutation.
- Suppression before seed creation and transactionally immediately before send.
- POPIA unsubscribe, bounce, erasure and suppression propagation.
- Safe audit trails with reason and timestamp, without raw secrets or unnecessary PII.
- Private service networking; Nginx HTTPS ingress only.
- Argument-safe process controls and strict allowlists.
- Durable leases, bounded retries, dead-letter behavior and duplicate-send prevention.

**Status:** NOT STARTED / UNVERIFIED  
**Evidence:** —

## 7. Campaign portal and Listmonk path prefix

The current approved UX exposes Campaigns at `https://leadpulse.uk/campaigns`. Prove the selected Listmonk version works behind that path prefix before integration is accepted:
- Base URL and generated links.
- Static assets and relative paths.
- API requests and response handling.
- Redirects and login/logout.
- Session cookie path/domain/security.
- Nginx proxy headers and rewrite behavior.
- Navigation back to `/main`.

Do not assume that a simple reverse proxy path rewrite is sufficient. If Listmonk requires a different supported deployment approach, present the trade-off to the CTO.

**Status:** BLOCKED — compatibility spike not yet approved/completed  
**Evidence:** —

## 8. Operational handoff and acceptance

Before declaring a service operational, record:
- Version and build identifier.
- Exact config path (without secret values).
- PM2 or Compose process/service identity.
- Health endpoint and observed result.
- Logs/metrics and resource limits.
- Migration status and backup/rollback evidence.
- Unit, integration and end-to-end tests.
- Recovery behavior for process crash, expired lease, network timeout and duplicate event.
- Security/privacy checks and acceptance date.

Do not start services, apply migrations, provision infrastructure or deploy as part of a documentation-only update.

**Status:** NOT STARTED / UNVERIFIED  
**Evidence:** —

## 9. PostgreSQL schema reconciliation

The CTO selected Option C on 2026-12-29: reconcile the Technical Specification v2.2 and Engineering Handoff Pack v2.2 field by field into one consolidated schema contract. See [POSTGRESQL_CONSOLIDATED_SCHEMA_CONTRACT.md](POSTGRESQL_CONSOLIDATED_SCHEMA_CONTRACT.md). This is a documentation proposal only. It does not authorize migrations, database changes, Listmonk provisioning or production access. Proposed choices requiring explicit confirmation are listed in the contract.

## 10. CTO decision and deviation log

| Date | Decision | Handoff area affected | Required engineering action |
|---|---|---|---|
| 2026-12-28 | One PostgreSQL instance and one persistent application database (Option A) | DDL and Compose database service | Prove Listmonk compatibility; remove separate DB container from future implementation |
| 2026-12-28 | Audit PM2 against actual implementation before choosing a process contract | Runtime config | Wait for source/build artifacts; freeze one version-controlled config |
| 2026-12-28 | Same-domain paths `/`, `/main`, `/campaigns` | Portal/proxy configuration | Verify path-prefix behavior and sessions |
| 2026-12-28 | No persistent staging/development database | Environment and testing | CI may use only disposable runner-scoped PostgreSQL, never production data |

## 10. Requirement update template

```text
Service / requirement:
Status: NOT STARTED | IN PROGRESS | IMPLEMENTED | VERIFIED | BLOCKED | SUPERSEDED
Version:
Config / code path:
Migration:
PR / commit:
Health check:
Tests:
Acceptance evidence:
Blocker / CTO decision:
Last reviewed:
```

---
**Source fidelity note:** This Markdown file is a living handoff index and implementation tracker, not a page-perfect transcription of every DDL/configuration/API/code block in the PDF. Consult the original v2.2 handoff PDF for exact contracts and copy those details into this file before implementation. The original PDF remains the immutable baseline.
