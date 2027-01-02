# Dependency and implementation backlog

**Status:** Engineering plan; no production activation authorized.
**Baseline audited:** `main` at `dfffee02fa0986b22dbf24251563ac30b7a0bc44` (2026-12-28).
**Feature work reviewed:** PRs #7–#14; all remain open and unmerged at audit time.
**Binding constraints:** the Engineering Specification and Engineering Handoff Pack v2.2; one existing production PostgreSQL server; no persistent staging/development database; CI may use disposable PostgreSQL; merges to `main` deploy production immediately.

## 1. Audit result

The current `main` branch is a small Next.js authentication/dashboard foundation. It contains login, setup, session and health routes, security helpers, PostgreSQL migrations, CI, and a PM2 definition for the dashboard. It does not yet contain the discovery, crawling, verification, enrichment, campaign, sender-relay or feedback workers required by the product specification.

| Area | Current evidence | Assessment |
|---|---|---|
| Dashboard/auth | Next.js 15.5.9, React 19.1.1, PostgreSQL client, bcrypt; login/setup/session APIs | Foundation only |
| Database | PostgreSQL 17 CI service; SQL migrations; `pg` client | Keep one production PG server; separate logical DBs only where approved |
| Source connector | PR #10 adds MySQL/PostgreSQL connector settings and `mysql2`; PR #12 adds bounded ID indexing | Prepared on unmerged feature chain; no live source scan verified |
| Admin LLM configuration | PR #9 adds encrypted settings and an OpenAI-compatible endpoint/model configuration | Settings foundation only; no enrichment pipeline |
| Discovery ledger | PRs #11–#12 add deterministic buckets, claims, leases, reaper, seed/suppression/query schema and index endpoint | Partial Gate 2 foundation; not a complete discovery scheduler or keyword fallback |
| Crawling/extraction | No Crawlee crawler, document parsers, robots/politeness policy or SSRF-tested fetch pipeline found on `main` | Not started |
| Verification/enrichment | No email verification pipeline, Reacher integration, SearXNG client or smolagents service integration found on `main` | Not started |
| Campaigns | No Listmonk client/sync, relay, reply poller, bounce/unsubscribe processor | Not started |
| Runtime | PM2 currently starts only `web-dashboard` | Worker process model not implemented |
| Deployment | CI then production deployment after successful push to `main`; release build uses `npm ci` | Preserve exact tested SHA; review deploy triggers before any merge |

### Open PR chain — do not merge as a substitute for Gate 1

- #7: same-origin mutation protection.
- #8: execution scope/delivery documentation.
- #9: admin settings and provider-neutral LLM endpoint/model configuration.
- #10: MySQL/PostgreSQL source connector.
- #11: local record-discovery schema and deterministic bucket foundation; its documentation claims CTO Gate 1 acceptance, which conflicts with the current project decision. Treat that claim as stale and keep Gate 1 ON HOLD.
- #12: bounded source-ID indexer and local atomic claim/reaper implementation; based on #11.
- #13: draft Gate 1 Nginx/auth/readiness preparation.
- #14: draft routing-contract documentation reconciliation.

PRs #9–#12 form a dependent branch chain (#10 based on #9, #11 based on #10, #12 based on #11). Do not merge these independently or assume their CI proves production compatibility. Rebase/reconcile the chain only after the relevant review and Gate 1 decisions. PRs #13–#14 remain unmerged.

## 2. Dependency baseline and pinning policy

The repository already tracks `package-lock.json`; this is the authoritative exact npm resolution for a given commit. The current workflow's `npm install --package-lock-only` before `npm ci` is unnecessary and weakens lockfile immutability. Remove it in a CI-only change after confirming lockfile consistency; CI should use `npm ci` directly.

Observed direct dependency ranges on `main`:
- `next ^15.5.9`
- `react ^19.1.1`, `react-dom ^19.1.1`
- `pg ^8.16.3`
- `bcryptjs ^3.0.2`
- TypeScript `^5.9.3` and corresponding Node/React/pg type packages.

PR #12 adds `mysql2 ^3.15.3`. Do not treat that dependency as part of `main` until its PR chain is reviewed and merged.

**Pinning rules**
1. Keep the committed npm lockfile; install with `npm ci` only. For production-critical direct dependencies, prefer exact package versions in `package.json` and commit the regenerated lockfile in the same PR.
2. Never use floating `latest` tags for containers or services. Pin Listmonk, SearXNG, Reacher and supporting images to a reviewed release tag plus immutable digest where registry support permits.
3. Record upstream version, image digest, license, runtime requirements and upgrade owner in a dependency inventory.
4. Add dependencies only in the feature PR that first uses them; include unit/integration/security tests and a rollback note.
5. Do not install product dependencies or sidecars on the production VPS during this implementation phase.

## 3. Target dependency inventory

These are candidate mature components aligned with the engineering source documents. Exact release pins must be selected and compatibility-tested in the implementation PR; this plan deliberately does not invent unverified current release numbers.

| Capability | Candidate | Intended use | Guardrail |
|---|---|---|---|
| Web dashboard/API | Existing Next.js + React | Admin UI and authenticated API | Retain unless a measured requirement justifies replacement |
| App database | Existing PostgreSQL 17 + `pg` | Application data, queue/claim ledger, migrations | Single existing production PG server; no PG container/server |
| External source connector | `mysql2` and existing `pg` | Read-only connection to configured client source | Dedicated read-only source credentials; TLS; strict identifier validation; connection and query timeouts |
| Web crawling | Crawlee (`crawlee` / `@crawlee/cheerio`) | Queue-driven website discovery and page extraction | Start HTTP/Cheerio crawler; browser crawler only if evidence requires it |
| Document parsing | `pdfjs-dist` for PDF; a reviewed spreadsheet parser for XLS/XLSX/CSV | Extract supported source documents | File-size/page/row limits, MIME sniffing, sandboxed parsing, malformed-file tests |
| Email syntax | Lightweight validator or equivalent | Syntax normalization/validation | Syntax is not deliverability |
| DNS/MX | Node DNS resolver | Domain/MX checks | Timeouts, bounded concurrency, cache and retry policy |
| Deliverability verification | Reacher service/API (optional) | SMTP-level best-effort verification | Treat port 25, greylisting and provider responses as inconclusive where appropriate; never infer validity from timeout |
| Search enrichment | SearXNG | Search API for company/contact enrichment | Internal-only service; outbound egress policy and rate limits |
| Agent orchestration | smolagents behind FastAPI | Optional bounded enrichment workflows | No arbitrary shell/tools; schema-validated input/output; hard timeouts and budgets |
| LLM inference | Admin-configured provider/base URL/model/API key | Extraction/enrichment inference | No fixed vendor/model; encrypt credentials; validate endpoint and block SSRF/private-network targets unless explicitly approved |
| Campaign engine | Listmonk | Campaign/list/template/subscriber management | Pinned release; separate logical `listmonk` DB on existing PG server; least-privilege role; SSO behavior proven separately |
| SMTP relay | Nodemailer + Mailparser and approved SMTP server | Outbound dispatch and inbound parsing | Dedicated sender identities, rate limits, DKIM/SPF/DMARC, suppression check immediately before send |
| Process supervision | Existing PM2 | Dashboard and bounded worker processes | Explicit process allowlist, separate OS user, restart limits, health checks |
| Service packaging | Docker Compose | Non-database sidecars only | No Postgres service; pin images/digests; private bind addresses and resource limits |
| Reverse proxy | Existing FASTPANEL/Nginx | TLS termination and `auth_request` boundary | Preserve unrelated vhosts; deploy only after domain/DNS/TLS Gate 1 checks |

## 4. Implementation sequence and acceptance tests

### Workstream A — repository and release hygiene
- Remove lockfile mutation from CI; run `npm ci` on all jobs.
- Add a dependency inventory with exact npm resolutions and container digests.
- Add migration registry/checksum tracking and a migration runner that refuses unknown or out-of-order migrations.
- Verify CI tests use only disposable PostgreSQL and cannot access production secrets/network.

**Acceptance**
- Clean checkout + `npm ci` leaves `package-lock.json` unchanged.
- Unit tests, typecheck, production build and disposable-PG integration tests pass.
- CI job fails if migration checksum changes after application or a migration is out of order.
- CI has no production host/database credentials and no route to production services.

### Workstream B — Gate 2 source discovery
- Review and reconcile PRs #9–#12 as one dependency chain.
- Finalize source connector configuration, encryption, TLS, read-only credentials and field mapping.
- Complete bounded keyset indexing of source IDs only; keep source table read-only.
- Implement deterministic buckets, concurrent claims with `FOR UPDATE SKIP LOCKED`, lease expiry/recovery, suppression and durable seed queue.
- Add keyword and bulk-URL fallback with admin-authored rules and bounded schedules.

**Acceptance**
- MySQL and PostgreSQL connector contract tests validate identifiers, TLS settings, timeouts and credential redaction.
- Integration test proves source transaction is read-only and no source DML is issued.
- Large source table indexing uses bounded keyset batches and resumes from cursor without gaps/duplicates.
- Concurrent workers receive disjoint leases; expired leases requeue; consumed/suppressed records cannot be reclaimed.
- Suppression is enforced before seed enqueue and rechecked downstream.
- Keyword and bulk fallback obey configured rate, schedule, country and deduplication rules.
- No live source indexing occurs until CTO authorizes it and confirms source credentials/permissions.

### Workstream C — crawling and extraction
- Implement Crawlee queue workers with per-domain concurrency, delay, retry caps, robots/politeness policy and durable checkpoints.
- Add URL normalization, canonical deduplication, redirect validation and SSRF protections.
- Add bounded HTML, PDF and spreadsheet extraction; retain provenance and extraction confidence.

**Acceptance**
- Block localhost, loopback, link-local, RFC1918, IPv6 local/mapped, metadata and DNS-rebinding targets at connection time.
- Reject unsafe schemes, credentials in URLs, redirect-to-private targets and oversized responses.
- Fixture tests cover HTML, malformed HTML, PDF, XLSX/CSV, corrupt files, encrypted files and parser resource limits.
- Worker crash/restart resumes safely; retries are bounded; duplicate pages do not create duplicate leads.
- Respect per-domain concurrency/delay and persist crawl provenance.

### Workstream D — scrubbing, verification and enrichment
- Normalize company/contact fields and email addresses.
- Implement syntax, disposable-domain and MX checks; integrate Reacher as optional best-effort verification.
- Add SearXNG search adapter and constrained smolagents/FastAPI orchestration.
- Complete admin-configurable LLM provider/base URL/model/key workflow and request budgets.

**Acceptance**
- Unit tests cover normalization, invalid syntax, disposable domains, MX missing/temporary DNS errors and retry classification.
- Reacher timeout/greylisting is classified unknown, not invalid.
- Enrichment results retain source URL, timestamp, confidence and raw evidence references.
- LLM endpoint tests cover TLS, DNS rebinding, redirect behavior, private/reserved IPv4/IPv6, response-size limits, timeout, malformed JSON and credential redaction.
- Admin can disable inference or change endpoint/model without a code deployment; no vendor/model is hardcoded.
- Agent actions are allowlisted, schema-validated, budgeted and unable to execute shell or arbitrary tools.

### Workstream E — lead management and campaign sync
- Implement lead review/filter/export, suppression and idempotent sync to Listmonk.
- Pin Listmonk and integrate its supported API; keep its database isolated logically, not on a separate server.
- Prove shared authentication/session behavior before enabling the Campaigns UI.

**Acceptance**
- Sync is idempotent across retries and process restarts.
- Unsubscribed, bounced, complained and manually suppressed contacts cannot be re-added or sent to.
- Listmonk migrations run only against logical database `listmonk` on the existing production PostgreSQL server after approved backup and role verification.
- Session/SSO tests prove login, logout, expiry, revocation and authorization in both apps; perimeter `auth_request` alone is not considered SSO proof.
- API failures, rate limits and partial syncs are observable and safely retried.

### Workstream F — sender relay and feedback
- Implement sender account rotation, rate limits, SMTP dispatch, inbound reply parsing, bounce processing and unsubscribe handling.
- Add final suppression check immediately before every send and durable send idempotency keys.

**Acceptance**
- Test SMTP success, temporary/permanent failures, timeouts and provider throttling.
- No duplicate send occurs after worker crash/retry.
- Sender limits and schedules are enforced per identity/domain.
- Replies and bounces map to the correct lead/campaign/sender with replay-safe processing.
- Unsubscribe/bounce/complaint events suppress future sends immediately.
- Secrets and message content are excluded from routine logs.

## 5. Production boundary

- Gate 1 remains **ON HOLD**. PR #11's contrary documentation statement is not authoritative.
- DNS and valid TLS are pending domain registration and Cloudflare zone visibility.
- Backup automation is installed and archive integrity/structural restore were tested; off-host backup and data-bearing disaster recovery remain unverified.
- Do not merge PRs #7–#14, deploy new dependencies, run migrations, provision Listmonk DB/role, activate Listmonk or change production services under this plan.
- Continue repository/CI implementation on feature branches. Production activation follows Gate 1 acceptance and the documented remediation sequence.
- No persistent staging/development database or second PostgreSQL server/container may be created.

## 6. Next engineering actions

1. Reconcile the dependent PR #9–#12 chain and review its migration/security behavior before adding new features.
2. Add the lockfile immutability/CI hygiene change.
3. Implement and test Gate 2 fallback scheduling and discovery queue completion.
4. Start Crawlee integration on a feature branch with fixture-only tests.
5. Maintain the dependency inventory and update exact version pins only in the PR that introduces each component.

**CTO decision required before production-affecting work:** Gate 1 acceptance remains a separate explicit decision. This plan does not request or imply that acceptance.
