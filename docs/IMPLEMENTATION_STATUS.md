# LeadPulse implementation status

Updated with each implementation PR. Statuses require evidence; code presence alone does not establish verification.

| Gate | Scope | Status | Evidence |
|---|---|---|---|
| 1 | Central authentication, first-admin lock, session JWT/cookie, encryption, Nginx boundary and Campaigns SSO | **ON HOLD** | DNS/TLS, active Nginx `auth_request`, production role isolation and real Listmonk session/SSO evidence remain incomplete. No Gate 1 acceptance is recorded. |
| 2 | Source connector, record indexing, deterministic buckets, claims/leases and discovery queue | IN REVIEW — consolidated foundation | PRs #9–#12 are being reconciled as one branch/package. No live source connection or source scan has been authorized or performed. |
| 3 | Crawling, document extraction and SSRF guard | NOT STARTED | Crawlee work intentionally deferred until Gate 2 foundation is reviewed. |
| 4 | Scrubbing, verification and enrichment | NOT STARTED | — |
| 5 | Lead filtering, export, suppression and campaign sync | NOT STARTED | — |
| 6 | Multi-sender dispatch and feedback | BLOCKED — campaign topology compatibility | — |
| 7 | Crash recovery and duplicate-send prevention | NOT STARTED | — |

## Gate 1 blockers — remain mandatory

- [ ] Domain registration, Cloudflare zone visibility, DNS resolution and valid TLS for `leadspulse.uk` and `campaigns.leadspulse.uk`.
- [ ] Active FASTPANEL/Nginx vhosts with the approved `auth_request` boundary and upstream isolation.
- [ ] Verified PostgreSQL role/database isolation; no application runtime superuser.
- [ ] Pinned Listmonk release installed and real-session login/logout/expiry/revocation/authorization SSO evidence.
- [ ] Verified backup/restore evidence and full Gate 1 verification record.
- [ ] CTO explicitly accepts Gate 1 after reviewing the evidence.

PR #11 contains an obsolete Gate 1 acceptance statement. It is void and non-authoritative; this status is **ON HOLD**. PRs #7–#15 remain open and unmerged. PR #16 is the separate CI/migration-controls prerequisite and remains unmerged.

## Authentication and admin configuration

- [x] Central authentication foundation and same-origin mutation checks are present in the PR stack; production-domain/browser verification remains outstanding.
- [x] Admin-managed provider-neutral LLM endpoint/model/key configuration is present; credentials use AES-256-GCM encryption.
- [x] Admin-managed MySQL/PostgreSQL source connector configuration is present; connector credentials use AES-256-GCM encryption.
- [ ] Complete security review of LLM endpoint SSRF defenses, source connector destination policy and least-privilege source credentials.
- [ ] Complete HTTP-level tests for protected APIs, CSRF and admin authorization.
- [ ] No provider/vendor/model is hardcoded; administrator supplies endpoint and model.

## Gate 2 — record-driven discovery foundation

- [x] Local schema for record claims, seed queue, suppression, keyword campaigns and admin-authored query rules.
- [x] Deterministic 0–1023 bucket derived from stable source record ID; bucket persisted only in LeadPulse PostgreSQL.
- [x] Bounded keyset source-ID indexer; source connection uses read-only transaction and imports IDs only.
- [x] Atomic `FOR UPDATE SKIP LOCKED` claims and expired-lease reaper.
- [ ] Verify source connector with a dedicated read-only source DB account and approved host/network policy.
- [ ] Add complete source-indexer pagination/duplicate/read-only integration coverage.
- [x] Implement suppression-first checks across record, keyword-result and bulk URL seeding; suppressed records are marked locally without search calls.
- [x] Implement website-first root-origin insertion and the `skip_serper_if_website_exists` / `run_both` policy.
- [x] Implement admin-authored query rule APIs, token rendering, conditions, priority, stop-on-match, per-record limits, per-rule/global daily request caps, estimated spend reservation, admin pause/resume and HTTP 429 auto-pause.
- [x] Implement admin-configured Serper key, cost-per-request, caps, enable and dry-run controls; search remains fail-closed until a positive cost and caps are configured and dry-run is disabled.
- [x] Implement manual keyword campaign create/run and bulk URL insertion with exact deep-link plus root-origin seeding and suppression filtering.
- [x] Add rule preview endpoint for supplied sample records; unit/integration coverage exercises suppression, website-first, query rules/caps and fallback deduplication.
- [x] Connect the batch processor to a singleton-lock worker lifecycle with bounded polling, heartbeat/counters and graceful shutdown; default dormant behind server-side flags.
- [x] Add 5–10 record automatic dry-run sampling, rule previews, dashboard telemetry and seed/campaign/claim counters; sampling is non-dispatching and source-read-only.
- [x] Add source schema mapping validation to the admin connection-test workflow; required source ID mapping and missing mapped columns are reported.
- [x] Add a five-attempt terminal failure cap for record processing and lease expiry.
- [ ] Verify the live source mapping with the admin connection-test workflow; blocked pending separate CTO authorization.
- [ ] CTO authorizes source connection details, live indexing and production Serper calls separately.

## Operational invariants

- One existing production PostgreSQL server only; logical DB separation is permitted, a second server/container is not.
- No persistent staging/development database. CI may use isolated disposable PostgreSQL services.
- Source client data is read-only. No source-table writes or schema changes.
- No production migrations from CI or deployment hooks. Use the reviewed migration runner only under the approved Gate 1 procedure.
- No Crawlee implementation until the consolidated Gate 2 foundation has passed review.
