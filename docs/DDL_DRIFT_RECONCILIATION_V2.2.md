# LeadPulse — DDL & Config Drift Reconciliation (v2.2 Baseline)

**Status:** Draft reconciliation reference (documentation only; no database changes)  
**Target repository:** `raaduns-stack/leadpulse`  
**Authority:** `LEADPULSE_SOURCE_OF_TRUTH.md` and the CTO's latest explicit decisions supersede conflicting historical notes in this document.

## 1. Database topology & isolation rule

- **Instance:** One PostgreSQL 17 server.
- **Persistent application databases:** Exactly one — `leadpulse_uk`. LeadPulse and Listmonk/Campaigns must use this same database.
- **Forbidden:** A second logical Listmonk database, `listmonk-db` PostgreSQL container, `listmonk_pgdata` volume, remote campaign database, or persistent staging/development database.
- If `CAMPAIGN_DATABASE_URL` is retained for compatibility, it must resolve to the same PostgreSQL instance and `leadpulse_uk` database as `DATABASE_URL`.
- Separate schemas and least-privilege roles may be evaluated only after compatibility is proven for the pinned Listmonk version, including schema/search_path behavior, migrations, extensions and object isolation. If compatibility cannot be proven, stop and refer the decision to the CTO. Do not create another database.
- No production database provisioning, migration, role, grant, schema, extension or data change is authorized by this documentation.

## 2. CTO-confirmed schema and configuration decisions

| Object / setting | Confirmed decision | Implementation gate |
| --- | --- | --- |
| `extracted_emails` email uniqueness | `UNIQUE (email, domain)`; email alone is not the uniqueness key. | Apply when the relevant schema is authored/reconciled. |
| `seed_urls` uniqueness | `UNIQUE (url, hop_depth)`. | Preserve URL plus hop-depth identity in the canonical schema. |
| Enrichment pacing | Numeric delay and jitter are admin-configurable. Defaults are not frozen by this decision. | Preserve configuration; do not hardcode a new default. |
| Sender daily limit | Unresolved by the CTO. | Keep configurable; do not choose 50 or 100 without a CTO decision. |
| Listmonk database integration | Same single persistent `leadpulse_uk` database as LeadPulse. | Prove pinned-version compatibility and least-privilege design before any migration. |

## 3. Existing DDL/config drift requiring evidence-led reconciliation

| Object / setting | Observed drift | Current handling |
| --- | --- | --- |
| `client_record_claims.random_bucket` | Migration 006 uses `SMALLINT CHECK (0..1023)`; an earlier handoff note cited `0..999` and `INT`. | Treat the checked-in migration and CTO-approved source of truth as authoritative; do not change production schema from this note. |
| `seed_urls` | Historical specifications used `SERIAL` and URL-only uniqueness; migration 006 uses `BIGSERIAL`, URL plus hop-depth uniqueness, leases and terminal states. | CTO confirms `UNIQUE (url, hop_depth)`; reconcile any implementation/migration drift to this decision through reviewed migration work. |
| `suppression_list` | Historical specifications and migration definitions differ in naming and audit fields. | Preserve suppression safety; reconcile audit fields in the relevant reviewed Gate 5/6 work. |
| `system_settings` | Historical defaults and checked-in migration/config values differ for role-based filtering, document size and enrichment controls. | Do not infer new defaults from historical documents. Keep enrichment pacing admin-configurable and return unresolved defaults to the CTO. |
| `extracted_emails` and `central_campaign_leads` | Historical sources differ on email uniqueness and `employee_count` type. | Email uniqueness is confirmed as `(email, domain)`. Keep `employee_count` type unresolved until supported by authoritative schema evidence/CTO decision. |
| Source connector & SSRF | Historical migration defaults mention MySQL; the external source engine and live schema remain subject to verification. | Keep live access gated; verify engine and columns through approved read-only inspection. Retain SSRF protections and private-address controls. |
| PM2 & workers | Draft process names/configuration may differ from built artifacts. | Reconcile against actual release artifacts and approved process configuration before runtime changes. |

## 4. Routing and deployment contract

- Public routes are `https://leadpulse.uk/` (landing), `https://leadpulse.uk/main` (main dashboard), and `https://leadpulse.uk/campaigns` (Campaigns/Listmonk).
- Campaigns uses same-domain path routing and central authentication. A Campaigns subdomain and parent-domain cookie contract are not the approved MVP routing contract.
- Validate Listmonk path-prefix handling for assets, API calls, redirects, login/session behavior and Nginx proxying before production cutover.
- Nginx remains the sole public HTTPS ingress; application and sidecar ports remain private/loopback.
- A successful CI run for a pushed `main` commit triggers the production deployment workflow. The workflow deploys the exact CI-tested commit. Merging an approved PR therefore initiates production deployment; there is no separate deployment approval.
- Documentation changes do not authorize database changes, infrastructure changes, or manual production edits.

## 5. PR and gate handling

- PRs are proposals until merged; `main` is the repository source of truth, subject to the CTO's latest explicit decisions.
- Reconcile historical PR notes against the current Source of Truth before using any old merge sequence or topology statement.
- Gate 1 remains ON HOLD until formal acceptance. Gate 3 remains DEFERRED.
- CI PostgreSQL integration tests may use only an ephemeral, runner-scoped disposable database. They must never use production credentials or data.
- Do not declare a gate passed without implementation review, required build/typecheck/tests, and live acceptance evidence.
