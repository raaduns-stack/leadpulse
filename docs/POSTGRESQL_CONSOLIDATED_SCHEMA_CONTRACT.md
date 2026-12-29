# LeadPulse PostgreSQL Consolidated Schema Contract

**Status:** DOCUMENTATION-ONLY RECONCILIATION — CTO decisions recorded 2026-12-29; no migration or production database change authorized.  
**Scope:** Reconcile Technical Specification v2.2 and Engineering Handoff Pack v2.2 under the CTO's single-instance/single-persistent-database decision.  
**Authority:** `LEADPULSE_SOURCE_OF_TRUTH.md` and latest explicit CTO decisions take precedence.  
**Production impact:** None. This document does not create, alter, migrate, seed, or connect to any database.

## 1. Binding topology

- Exactly one PostgreSQL instance and one persistent application database (`leadpulse_uk`).
- LeadPulse and Campaigns/Listmonk must use that same database.
- Component isolation may use separate schemas and least-privilege roles only after the selected Listmonk version is proven to support the required schema/search_path/migration behavior.
- No separate Listmonk logical database/container/volume, remote campaign database, persistent staging database, or persistent development database.
- If `CAMPAIGN_DATABASE_URL` is retained, it must resolve to the same PostgreSQL instance and `leadpulse_uk` database as `DATABASE_URL`.
- CI may use only a disposable runner-scoped PostgreSQL service, never production data or credentials.
- No schema, database, role, grant, extension, or migration ownership is authorized by this document.

## 2. Reconciliation rules

1. Preserve the explicit CTO decisions and product behavior in the source-of-truth document.
2. Preserve specification v2.2 semantics where the two PDFs directly conflict, unless an additive handoff requirement is necessary to meet the same product behavior.
3. Adopt handoff fields that add operational durability (leases, retries, error state, idempotency, sender logs) only where they do not change the meaning or cardinality of specification data.
4. Do not resolve a conflict by silently coercing or discarding source data.
5. Treat defaults, constraints, indexes, foreign keys, ownership, schema placement and migration ordering as part of the contract—not implementation trivia.
6. Before executable migrations are authored, validate every selected Listmonk compatibility assumption and obtain CTO approval of this contract's proposed canonical choices.

## 3. Conflict register and proposed canonical resolutions

| Area | Specification v2.2 | Handoff v2.2 | Proposed canonical resolution | Rationale / gate |
|---|---|---|---|---|
| Claim bucket | SMALLINT, 0–1023 | INT, 0–999 | SMALLINT, range 0–1023 | Retains specification's 1024-bucket selection design; add explicit CHECK constraint. |
| Claim state | unclaimed, leased, consumed, skipped_suppressed | adds suppressed/failed | Preserve specification states and add failed only if retry/dead-letter workflow requires it; map suppression explicitly | Define one finite state machine and transitions before migration. |
| Claim lease metadata | lease expiry, consumed time | leased_by, retry_count, updated_at, last_error | Add leased_by, retry_count, updated_at, last_error | Operational additions; preserve source semantics. |
| Claim counters | queries_executed, seeds_enqueued | same | Keep both | Compatible. |
| Seed primary key | SERIAL; URL UNIQUE | BIGSERIAL; UNIQUE(url, hop_depth) | BIGSERIAL; UNIQUE(url, hop_depth) | CTO decision: seed uniqueness is URL plus hop depth. |
| Seed recovery | queued_at | lease_expires_at, completed_at, retry_count, max_retries, last_error | Adopt durable lease/retry/completion fields | Required for crash recovery; define queued/leased transition semantics. |
| Extracted email identity | UNIQUE(email, domain) | UNIQUE(email) | UNIQUE(email, domain) | CTO decision: email uniqueness is scoped to the email/domain pair; global suppression remains a separate behavior. |
| Extracted email primary key | SERIAL | BIGSERIAL | BIGSERIAL | Capacity-safe additive choice; no behavior loss. |
| employee_count | VARCHAR(100) | INT | VARCHAR(100) | Source values may be ranges, labels, or approximate counts; text avoids lossy coercion. Normalize numeric interpretation separately if needed. |
| Email processing recovery | locked_at, error_message | lease_expires_at, retry_count, updated_at | Adopt lease expiry, retry count and updated_at; retain locked_at/error_message during compatibility period | Durable worker recovery without losing existing fields. |
| Email synchronization | synced_at, sync_error | synced_at, sync_idempotency_key | Keep synced_at and sync_error; add unique sync_idempotency_key | Idempotent sync; retain useful failure diagnostics. |
| Suppression | email/domain unique; reason; added_at | adds source and target check | Adopt source and target check; preserve specification reason values and timestamp semantics | Better auditability; require exactly one or explicitly defined target semantics. |
| Serper rules | gl, hl, num, tbs, allow/block arrays, conditions, stop_on_match | serper_options JSONB, max_queries_per_record, daily_request_cap | Keep explicit typed search fields and conditions; adopt max_queries_per_record and daily_request_cap; use JSONB only for provider-specific extension options not duplicating typed fields | Avoid two competing sources of truth for the same search option. |
| Rule matching | priority, active, query template | same plus additional controls | Keep both; enforce deterministic priority then id ordering | Stable rule evaluation. |
| Source connector | source_db_ssl BOOLEAN; default port 3306; table default clients | ssl_mode VARCHAR; configurable table; table default dataset-qualified name | Canonicalize to one SSL representation and retain dynamic engine/port/table configuration; no hardcoded engine assumption | Actual external source engine and endpoint remain unverified. |
| Enrichment delay | INT default 10 seconds; jitter INT default 10 | NUMERIC(6,2) default 1.5 seconds; jitter 2 seconds | Use admin-configurable NUMERIC(6,2) delay and jitter; do not freeze conflicting defaults | CTO decision: pacing is configuration-controlled; production defaults remain subject to operational validation. |
| Enrichment concurrency/caps | concurrency 2; daily cap 2000; timeout 5s | concurrency 4; daily cap 5000; timeout 25s | Store all as admin-configurable; do not freeze conflicting defaults in executable migrations until operational limits are confirmed | Runtime safety and external-provider cost/rate limits. |
| Campaign sender delay | min_delay_seconds | min_interval_seconds | Canonical column min_delay_seconds; document API alias only if compatibility requires it | One name and one semantic meaning. |
| Sender defaults | daily_limit 100; min delay 45; jitter 30 | daily_limit 50; min interval 45; jitter 30 | Keep admin-configurable; daily-limit default unresolved | CTO decision: do not select 50 or 100; retain explicit confirmation requirement. |
| Sender providers | custom_smtp, google_apps_script, microsoft_oauth, gmail_oauth | same provider family | MVP enables custom_smtp and google_apps_script; defer OAuth providers as specified | Aligns MVP scope; schema may store provider type only when supported. |
| Campaign lead store | separate/remote central campaign table | central_campaign_leads DDL | Store campaign data in the one approved database/schema if Listmonk compatibility permits; no remote DB URL | CTO Option A supersedes remote topology examples. |
| User/session tables | SERIAL user id; varchar session id; revocation and metadata | BIGSERIAL user id; UUID session id; minimal fields | Match the implemented central auth/session model and existing migrations; do not create a competing auth schema | Authentication implementation already exists; inspect current migration/code before defining final DDL. |
| Campaign sender logs | minimal sender/email/time | provider, status, message id, error | Adopt richer audit fields with bounded PII retention and redaction | Operational feedback and delivery reconciliation. |

## 4. Canonical design requirements

### 4.1 Discovery and claims

- Source records remain read-only.
- The LeadPulse claim ledger owns all consumption, lease and retry state.
- Use bucketed selection with `FOR UPDATE SKIP LOCKED`; do not repeatedly sort the source table randomly.
- Claim-state transitions must be explicit, transactional and idempotent.
- Expired leases must be recoverable without duplicate seed creation.
- Suppression must be checked before every seed insertion path.

### 4.2 Seed URLs

- Preserve source record, campaign, keyword, discovery source, hop depth and original discovered URL.
- Normalize URLs without losing the exact organic result URL required for traceability.
- Enforce uniqueness on `(url, hop_depth)`; identical URLs at different crawl depths remain distinct records.
- Retry state must be bounded; exhausted work must enter a visible dead-letter state.

### 4.3 Extracted emails and suppression

- Preserve the source specification's ability to represent employee-count labels/ranges.
- Email row identity is scoped by `(email, domain)`; global suppression remains independently enforceable.
- Suppression must be independently enforceable by email and/or domain.
- Enforce suppression transactionally immediately before campaign dispatch authorization.
- Keep source URL, source type, verification state, enrichment state and sync idempotency evidence.
- Do not log plaintext credentials or unnecessary personal data.

### 4.4 Search and enrichment configuration

- Typed columns are authoritative for stable, commonly queried options.
- JSONB is reserved for provider-specific options without duplicating typed fields.
- Provider/model/base URL/API configuration remains administrator-configurable.
- No model/provider is hardcoded as a final decision by this schema reconciliation.
- Store request caps, retries, timeout, concurrency and pacing explicitly; enforce bounded behavior in workers.
- Keep secrets encrypted at rest using the approved AES-256-GCM key-management contract.

### 4.5 Campaign and sender data

- Campaign data must reside in the one approved PostgreSQL database.
- Listmonk compatibility, schema selection, migrations, extensions, grants and ownership must be proven before migration design is finalized.
- Use one canonical sender pacing field name.
- Sender quota reservation, suppression decision and dispatch authorization must share a safe transaction boundary.
- Keep sender event status and idempotency evidence sufficient to prevent duplicate sends.
- MVP sender providers are `custom_smtp` and `google_apps_script`; OAuth providers remain deferred.

### 4.6 Authentication

- Do not create duplicate users or sessions tables without reconciling with the existing central authentication implementation.
- The existing implementation and migrations are authoritative for already-built authentication behavior, subject to the source-of-truth and security requirements.
- Campaign access must use central authentication; Listmonk API credentials are server-to-server secrets, not a substitute for user authentication.

## 5. CTO decisions recorded 2026-12-29

1. **Email uniqueness — CONFIRMED:** `UNIQUE (email, domain)`.
2. **Seed URL uniqueness — CONFIRMED:** `UNIQUE (url, hop_depth)`.
3. **Enrichment pacing — CONFIRMED:** delay and jitter are admin-configurable numeric settings; conflicting specification/handoff defaults are not promoted to fixed production defaults by this decision.
4. **Sender daily limit — UNRESOLVED:** neither 50 nor 100 is selected. Keep the setting configurable and require a separate CTO confirmation before freezing a production default.
5. **Listmonk — CONFIRMED CONSTRAINT:** retain one persistent PostgreSQL database. Prove pinned Listmonk version compatibility with the same database, including schema/search_path isolation, migration behavior, extensions and least-privilege permissions, before authoring or executing migrations. If proof fails, stop and escalate; do not create a second database.

These decisions resolve the documentation conflict register only. They do not authorize schema creation, database/role/grant/extension changes, migrations, data changes or production access.

## 6. Migration authoring gate

Executable migrations may be prepared only after:

- This contract's proposed canonical choices are accepted by the CTO.
- Existing repository migrations and application queries are inventoried.
- The pinned Listmonk release is tested for single-database/schema isolation, migration behavior and extension requirements.
- A least-privilege role/schema/search_path plan is reviewed.
- Constraint and index behavior is tested with representative data volumes.
- Migration ordering, idempotency, backup/restore and rollback strategy are documented.
- No production connection is used for experiments.

**Current status: BLOCKED — documentation reconciliation only.** No migration files have been changed or executed. No production database connection was made.

## 7. Source references

- Technical Specification v2.2, sections 4.1–4.2 and related Stage 0/Stage 4 requirements.
- Engineering Handoff Pack v2.2, section 1 (consolidated DDL), sections 2–5 and section 8.
- `LEADPULSE_SOURCE_OF_TRUTH.md`, sections 1, 7, 9.1 and 9.4.
- `docs/TECHNICAL_SPECIFICATION_V2.2.md`.
- `docs/ENGINEERING_HANDOFF_V2.2.md`.
- `docs/AUTHENTICATION_INTEGRATION.md`.

The supplied PDFs remain immutable source artifacts. This contract is the reconciliation layer and does not replace either PDF.
