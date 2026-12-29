# LeadPulse — DDL & Config Drift Reconciliation (v2.2 Baseline)

**Status:** Draft reconciliation reference (documentation only; no database changes)  
**Target repository:** `raaduns-stack/leadpulse`  
**Scope:** Reconciles open PRs (#9–#12, #17) against the v2.2 Google Drive specs, notebook excerpts, and CTO-approved PostgreSQL 17 topology (`leadpulse_uk` + `listmonk`).

## 1. Database Topology & Isolation Rule
- **Instance:** Single PostgreSQL 17 server (host baseline: Ubuntu 22.04.5 LTS).
- **Databases:** Two logical databases — `leadpulse_uk` (`DATABASE_URL`, application/discovery/claims/settings) and `listmonk` (`CAMPAIGN_DATABASE_URL`, campaign engine).
- **Forbidden:** No `listmonk-db` PostgreSQL 16 container, no `listmonk_pgdata` volume, no remote campaign DB, no persistent staging/dev DB, and no cross-pool `BEGIN/COMMIT` in `sender-relay`.

## 2. Reconciled Schema & Config Matrix

| Object / Setting | Open PRs (#9–#12, #17) | v2.2 Spec / Notebook | Canonical Baseline Decision |
| --- | --- | --- | --- |
| `client_record_claims.random_bucket` | `SMALLINT CHECK (0..1023)` (`migrations/006`) | Earlier handoff note cited `0..999` (`INT`) | Keep `SMALLINT` `0..1023` in consolidated Gate 2 PR #26 (`migrations/006`). |
| `seed_urls` | `BIGSERIAL`, `UNIQUE (url, hop_depth)`, `done` & `dead_letter`, leases | `SERIAL`, `url TEXT UNIQUE`, `pending`/`queued`/`failed` | Keep consolidated Gate 2 PR #26 `migrations/006` schema. |
| `suppression_list` | `BIGSERIAL`, `source`, non-null `email/domain` check | `SERIAL`, `reason`, `added_at` | Keep Gate 2 PR #26 `migrations/006`; add POPIA audit columns in Gate 5/6 migration. |
| `system_settings` | LLM (`004`), MySQL/PG source connector (`005`), Serper/discovery caps (`006`–`007`) | `filter_role_based_emails` (default `FALSE`), `max_doc_size_mb` (`15`), SearXNG/smolagents throttling | Keep `004`–`006` for the closed Gate 2 baseline; reconcile `filter_role_based_emails` and enrichment columns in Gates 3–4. |
| `extracted_emails` & `central_campaign_leads` | Deferred past Gate 2 | Email status/MX/SMTP + central ledger | Author in Gates 3–5 after resolving `UNIQUE (email, domain)` vs `email UNIQUE` and `employee_count` type. |
| Source connector & SSRF | `migrations/005` defaults `mysql:3306`; PR #17 adds `SOURCE_CONNECTOR_PRIVATE_ALLOWLIST` + DNS pinning | Read-only `trustedg_alpha-marketing-saas.clients` (~3.18M rows) | Keep source connector/indexing disabled by default; explicit admin enablement is required before any source indexing. Gate 2 closure does not authorize live source access. |
| PM2 & workers | `npm run worker:discovery` | Draft `ecosystem.config.js` (`crawlee-daemon`, `enrich-worker`, `sender-relay`, `reply-poller`) | Reconcile against verified `dist/` artifacts during Gate 3/6. |

## 3. PR Triage & Merge Sequence
1. Merge **PR #18** (root authority) and **PR #20** (`docs/` sync) once CI is green.
2. Merge **PR #16** (deterministic CI + migration runner/checksums).
3. **Gate 2 is closed at minimum viable scope in PR #26** (`feat/gate2-consolidated-main`). PR #26 remains draft/unmerged; no further CI run is a separate Gate 2 acceptance gate. CTO retains the normal merge decision.
4. Reconcile/dedupe **PR #19** and **PRs #7, #8, #13–#15** against `leadpulse.uk` / `campaigns.leadpulse.uk`, `.leadspulse.uk` cookie scope, and two-logical-DB isolation.
