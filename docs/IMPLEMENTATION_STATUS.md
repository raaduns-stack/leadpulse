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
- [ ] Implement suppression-first checks, website-first seed insertion and normalized root-origin deduplication.
- [ ] Implement rule templating, conditions, dry-run preview, query caps and Serper quota pause.
- [ ] Implement manual keyword and bulk URL fallback, scheduling, admin UI and telemetry.
- [ ] CTO authorizes source connection details and any live indexing separately.

## Operational invariants

- One existing production PostgreSQL server only; logical DB separation is permitted, a second server/container is not.
- No persistent staging/development database. CI may use isolated disposable PostgreSQL services.
- Source client data is read-only. No source-table writes or schema changes.
- No production migrations from CI or deployment hooks. Use the reviewed migration runner only under the approved Gate 1 procedure.
- No Crawlee implementation until the consolidated Gate 2 foundation has passed review.
