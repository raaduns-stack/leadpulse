# LeadPulse (CrawlForge) — Execution Plan and Scope Lock

**Status:** Proposed execution baseline; CTO approval is controlling.  
**Applies to:** Engineering Specification v2.2 and Engineering Handoff Pack v2.2.  
**Purpose:** Keep implementation aligned to the supplied specifications and prevent unapproved architecture changes, repeated planning, or unrelated hardening from displacing product delivery.

This document is an execution addendum. It does not silently replace existing requirements. Where it conflicts with an explicit CTO decision, the CTO decision controls. Where the supplied specification and handoff pack conflict, stop and raise the conflict for CTO direction.

## 1. Product objective and delivery rule

Deliver the specified LeadPulse system in its documented stages: source-record-driven discovery, crawling and extraction, email scrubbing and verification, enrichment, lead management/sync, and the campaign portal with sender relay and feedback/recovery.

Engineering work must produce a usable product increment at each stage. Do not substitute open-ended infrastructure work, speculative redesign, or additional security projects for the next specified deliverable. Security work is required when it blocks the current stage, protects production data/secrets, or is an explicit stage acceptance criterion; otherwise record it for the appropriate stage and continue product delivery.

**Definition of progress:** a merged, tested increment that implements a named specification requirement and has evidence in the implementation tracker. Research, plans, scaffolding, and infrastructure installation alone do not count as a completed product stage.

## 2. Fixed architecture and CTO decisions

1. **One persistent application database:** the production PostgreSQL database is the only persistent application database. Do not create or use a separate staging/development database or a second persistent database for Listmonk. Adapt integrated components to the approved production PostgreSQL instance and isolate their schemas/roles as appropriate.
2. **Deployment:** an approved PR merged into `main` triggers production deployment immediately. No second deployment approval is required. CI/test environments may use disposable databases strictly for automated tests; they are not persistent application environments.
3. **LLM provider:** provider-neutral configuration. Do not assume Ollama and do not select a provider on the CTO's behalf. Support an OpenAI-compatible API configuration with:
   - admin-configurable API base URL;
   - encrypted API key at rest using the project's AES-256-GCM key management;
   - admin-configurable model ID;
   - model discovery when the endpoint supports it, plus manual model ID entry when it does not;
   - an explicit connection/model test;
   - masked secrets in all read responses and logs;
   - an enabled/disabled control and graceful degradation when the endpoint is unavailable or disabled.
   Do not hardcode a vendor, endpoint, model, or default credential.
4. **Mature components:** use the mature projects and libraries identified in the source specifications (including Crawlee, established PDF/spreadsheet/CSV parsers, SearXNG, smolagents/FastAPI, Reacher where enabled, Listmonk, and standard Node.js libraries). Build only the project-specific orchestration, adapters, UI, policies, and custom logic required by the specification. Do not rewrite mature systems without a demonstrated compatibility or requirement gap.
5. **Source data:** treat the specified source dataset as read-only. Track consumption/claims locally; do not mutate source records.
6. **Production safety:** preserve existing hosted services and sites. Do not change DNS, TLS, mail routing, reverse-proxy topology, or unrelated services as part of feature work without a separately approved, evidence-backed change.

## 3. Delivery sequence and stage exit criteria

The specification's gate order is mandatory. Complete and obtain CTO acceptance for a gate before starting the next gated stage.

| Order | Work package | Required outcome / exit evidence | Estimate |
|---|---|---|---:|
| 0 | Gate 1 completion — authentication and security baseline | Close the already identified Gate 1 gaps: protected API coverage, session/logout behavior, CSRF and dependency review, first-admin/session tests, shared auth integration and campaign-proxy compatibility checks that are required by the source spec. Publish CI evidence and a concise acceptance checklist. CTO explicitly accepts Gate 1. Avoid unrelated security expansion. | Remaining effort to be re-estimated from the current PR and test results |
| 1 | Foundation and admin configuration | Production-safe migrations and application foundations; admin settings/setup UI; read-only source connector and dynamic field mapping; encrypted credentials; provider-neutral LLM settings and connection test; operational visibility. No second persistent DB. | 3–5 days foundation + 4–6 days admin configuration |
| 2 | Gate 2 — record-driven discovery | Record claim/lease workflow using bucketed `FOR UPDATE SKIP LOCKED`; suppression checks; website-first direct crawl; ordered admin query rules and caps; Serper as optional/secondary fallback; manual keyword campaigns and bulk URL seed. Demonstrate retries, lease recovery, and no mutation of source data. | 5–8 days |
| 3 | Gate 3 — crawling and extraction | Crawlee daemon, robots/domain politeness, queue recovery, HTML email extraction/obfuscation decoding, PDF/XLSX/CSV extraction using established parsers in a bounded worker pool, SSRF protections. | 5–8 days |
| 4 | Gate 4 — scrubbing, verification and enrichment | Syntax/disposable/trap/role filters, DNS MX checks, optional Reacher, SearXNG + smolagents enrichment waterfall, configurable LLM adapter, caching/throttling/retries, graceful degradation. | 5–8 days |
| 5 | Gate 5 — lead operations and sync | Leads UI, filtering, review/export, suppression enforcement and idempotent push to the specified campaign destination. | 4–6 days |
| 6 | Campaign Engine — portal integration | Deploy/configure the specified Listmonk-based campaign portal using the single approved PostgreSQL database; apply LeadPulse theme/navigation and verify shared authentication, routing and API integration. | 4–6 days |
| 7 | Sender relay and feedback | Multi-sender selection, quota/throttling, approved SMTP/Apps Script methods, reply/bounce/unsubscribe feedback, suppression propagation and audit trail. Deferred OAuth providers remain out of MVP unless CTO changes scope. | 5–8 days |
| 8 | Gate 7 — recovery and reliability | Crash recovery, stale lease reaping, idempotency and duplicate-send prevention; failure/backoff/dead-letter tests and operational alerts. | 4–6 days |
| 9 | Production acceptance | End-to-end evidence across the approved production topology, resource limits, backups/rollback checks, security/privacy checks and operator runbook. | 3–5 days |

**Planning estimate:** approximately 8–12 weeks for one engineer with limited overlap and no major blockers. This is an engineering estimate, not a source-spec commitment. Re-estimate after Gate 1 closure and after each stage; report variance with evidence, not optimistic dates.

## 4. Immediate execution steps

1. Freeze this addendum as the working execution baseline after CTO review.
2. Finish only the outstanding Gate 1 acceptance items already recorded in `docs/IMPLEMENTATION_STATUS.md`; keep the work bounded to the gate's exit criteria.
3. Submit the Gate 1 evidence and obtain explicit CTO acceptance.
4. Start Gate 2 immediately after acceptance. The first product milestone is Foundation + Admin Configuration + Record-Driven Discovery, targeting a usable dashboard, source connection/mapping, configurable LLM endpoint, record claims/leases, website-first seeding, query rules and manual/Serper fallback.
5. Continue through Gates 3–7 in order. At each stage: implement the specified behavior, add migrations only when required, add focused unit/integration/E2E tests, update `docs/IMPLEMENTATION_STATUS.md`, open a PR, and merge when approved.
6. On merge to `main`, production deployment starts automatically. Verify the deployed commit and health checks; do not create a separate deployment-approval step.

## 5. Anti-diversion controls

- Maintain one ordered implementation backlog mapped to the stages and requirements in the source PDFs. Every task must cite a requirement or a release-blocking defect.
- Do not reopen architecture/provider selection already decided in this addendum unless new evidence demonstrates a blocker; present the evidence and options to the CTO before changing direction.
- Do not install every optional service at once. Add each mature component when its stage requires it; measure VPS memory/CPU and enforce documented limits.
- Do not introduce local Ollama, a new LLM vendor, a second persistent database, multi-tenancy, billing, multi-VPS clustering, BI, or complex CRM into the v2.2 MVP without explicit CTO approval.
- Do not expand Gate 1 into a general hardening program. Close its acceptance criteria, obtain acceptance, and move to product delivery.
- When a source requirement is ambiguous or contradictory, stop only the affected decision, state the exact conflict, and present concise options to the CTO. Continue unaffected work.
- Weekly reporting must contain: completed requirement IDs/features, PR/commit and CI evidence, deployed commit/health where applicable, blockers requiring CTO decision, and the next specified deliverable. Avoid status-only activity reports.

## 6. Source alignment and known implementation constraints

- This addendum supplements the two supplied v2.2 PDFs; it does not replace their detailed schemas, API contracts, worker behavior, or stage requirements.
- The handoff examples include a dedicated Listmonk PostgreSQL container and multiple DB URLs. These examples are overridden by the single-production-database rule above; adapt Listmonk to the approved PostgreSQL service rather than creating another persistent database.
- The enrichment examples include Ollama-specific request code/defaults. These are overridden by the provider-neutral LLM decision above; implement an OpenAI-compatible adapter and retain graceful degradation.
- The VPS has previously been measured at approximately 4 vCPU and 7.8 GiB RAM. Treat it as a constrained minimum-sized host: validate current resource headroom before enabling optional sidecars or increasing worker concurrency. Do not assume the recommended larger-host profile is available.
- Gate 1 is currently recorded as in progress; Gate 2 remains not started until explicit CTO acceptance of Gate 1. Update this statement as tracker evidence changes.

## 7. Change control

Only the CTO may approve changes to product scope, stage order, provider policy, persistent database topology, production deployment policy, or deferred MVP features. Engineering may propose changes with evidence, impact, cost, and alternatives; no material change is implemented by assumption.
