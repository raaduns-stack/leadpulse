# LeadPulse — Open PR Triage & Merge Plan (#7–#21)

**Repository:** `raaduns-stack/leadpulse`  
**Baseline date:** 2026-12-29  
**Policy note:** Merging any pull request into `main` triggers the production CI/CD deployment flow immediately.

## 1. Recommended Merge Sequence

1. **PR #18** (`docs/update-source-of-truth-v2.2`) — Root authority (`LEADPULSE_SOURCE_OF_TRUTH.md`, `AGENT_INSTRUCTIONS.md`).
2. **PR #20** (`docs/sync-docs-baseline-v2.2`) — `docs/` baseline sync (`AUTHENTICATION_INTEGRATION.md`, `PRODUCTION_DEPLOYMENT.md`, `IMPLEMENTATION_STATUS.md`).
3. **PR #21** (`docs/ddl-drift-reconciliation-v2.2`) — DDL & config drift reconciliation matrix.
4. **PR #16** (`eng/ci-migration-controls`) — Deterministic `npm ci` + migration runner/checksums (prerequisite for #17).
5. **PR #26** (`feat/gate2-consolidated-main`) — Gate 2 minimum viable implementation is closed. PR remains draft/unmerged; no further CI run is a separate acceptance gate. CTO retains the normal merge decision.

## 2. PRs to Dedupe, Hold, or Close After Triage

- **Gate 2 closure:** PR #26 supersedes the earlier Gate 2 slices as the consolidated implementation record. Do not keep Gate 2 open pending another CI run. PR #26 remains unmerged until the CTO's normal PR decision.

- **PR #19** (`docs/consolidated-postgres-contract`) — Review and dedupe against #18, #20, and #21 before merging to avoid overlapping documentation churn.
- **PRs #9–#12** (stacked Gate 2 slices) — Keep open for review history until PR #17 is accepted, then close as superseded.
- **PRs #7, #13, #14** (Gate 1 auth/CSRF, Nginx/cookie prep, subdomain routing docs) — Reconcile against `leadspulse.uk` / `campaigns.leadspulse.uk`, `.leadspulse.uk` cookie scope, Nginx `auth_request`, and two-logical-DB PostgreSQL 17 isolation before Gate 1 sign-off.
- **PRs #8, #15** (scope lock & dependency backlog drafts) — Close or fold once #18, #20, and #21 are merged.

## 3. Mandatory Guardrails

- **Database topology:** Single PostgreSQL 17 instance with two logical DBs (`leadpulse_uk` and `listmonk`, least-privilege roles). No `listmonk-db` container, no remote campaign DB, and no persistent staging/dev DB.
- **Migrations & live access:** No automatic production migrations in CI/deploy hooks; keep `SOURCE_CONNECTOR_LIVE_ACCESS_ENABLED` disabled until CTO authorization.
- **PM2 contract:** Reconcile process names, scripts, and memory limits against verified `dist/` artifacts before changing live PM2 state.
