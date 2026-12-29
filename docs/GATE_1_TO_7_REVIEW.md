# LeadPulse (CrawlForge) — Gate 1–7 Review

**Date:** December 29, 2026  
**Repository:** `raaduns-stack/leadpulse`  
**Status:** Point-in-time snapshot (verify live GitHub/VPS state before merging or deploying)

## Confirmed Architecture Decisions

- **Queue / DLQ management:** Retain PostgreSQL `FOR UPDATE SKIP LOCKED` bucketed claims/leases for the single-VPS baseline; adopt a mature queue/DLQ broker (e.g., BullMQ/Redis) only if SQL leases are outgrown.
- **Gate 7 monitoring:** Add **Prometheus + Grafana** (alongside PM2/logrotate and `pg_dump` backup/restore verification).
- **Enrichment engine:** Keep **self-hosted SearXNG + `smolagents`** as-is (with Serper.dev as optional/fallback discovery).

## Summary Matrix (Gates 1–7)

| Gate | Status (per log) | Core Tech Stack | Biggest Remaining Gap |
| :--- | :--- | :--- | :--- |
| **Gate 1** | **ON HOLD** | Next.js (App Router), PostgreSQL 17, Nginx (`auth_request`), TLS/Certbot, AES-256-GCM, Docker (Listmonk) | Live DNS/TLS, FASTPANEL/Nginx vhost & `auth_request`, DB role isolation, Listmonk SSO, final PR sign-off |
| **Gate 2** | **CLOSED — MINIMUM VIABLE SCOPE** | TypeScript, PostgreSQL (`FOR UPDATE SKIP LOCKED`), MySQL/PG read-only connector, Serper.dev | Implementation closed; PR #26 remains draft/unmerged pending normal CTO PR decision. No production activity. |
| **Gate 3** | **NOT STARTED** | Node.js/TypeScript, Crawlee (`CheerioCrawler`), `worker_threads`, `pdf-parse`/`pdfjs-dist`, `xlsx`/`exceljs`, `csv-parse` | Daemon implementation, obfuscation/doc parsers, SSRF/redirect/IP-pinning guards, stale-lock reaping |
| **Gate 4** | **NOT STARTED** | `email-addresses`/`validator`, `mailchecker`, `dns/promises`, Reacher (optional), SearXNG, `smolagents` (FastAPI), Ollama/LLM | `enrichWorker.ts`, sidecar deployment/sync, domain dedup & free-webmail bypass, quota/timeout fallbacks |
| **Gate 5** | **NOT STARTED** | Next.js Leads Explorer, PostgreSQL (`suppression_list`, `central_campaign_leads`), Listmonk API, CSV export | `syncWorker.ts`, `/api/*` routes, idempotent push/export, hard pre-sync & pre-send POPIA suppression |
| **Gate 6** | **BLOCKED** | Listmonk, Node.js `sender-relay` (`nodemailer`/SMTP, Google Apps Script Web Apps), `reply-poller`, webhooks | Atomic sender reservations, single-client DB txns, AES-256-GCM decrypt, bounce-to-lead-status sync |
| **Gate 7** | **NOT STARTED** | PM2 (`ecosystem.config.js`, `pm2-logrotate`), Prometheus + Grafana, PostgreSQL leases/reaper, GitHub Actions CI, `pg_dump` | Crash/kill tests, lease recovery & DLQ proof, duplicate-send tests, end-to-end MVP sign-off |

## Gate-by-Gate Breakdown

### Gate 1 — Auth & Security Baseline
- **Tasks:** Central login issuing a parent-domain `HttpOnly` cookie, `401` on unauthenticated `/api/*`, AES-256-GCM round-trip encryption & secret redaction, Nginx `auth_request` routing, and isolated DB/Listmonk setup.
- **Achieved:** Auth/security foundations, cookie/readiness prep, routing doc alignment, and root/docs reconciliation.
- **What is left:** Live DNS/TLS validation, FASTPANEL/Nginx vhost & `auth_request` verification, PostgreSQL 17 role isolation (`leadpulse_uk` + `listmonk` logical DBs, no runtime `fastuser` superuser), Listmonk SSO check, backup/restore proof, and merging/reconciling the Gate 1 PR chain.
- **Tech:** Next.js App Router, PostgreSQL 17, Nginx (`auth_request`), TLS/Certbot, AES-256-GCM, Docker Compose (Listmonk).

### Gate 2 — Record-Driven Discovery, Query Rules & Fallback Seeding
- **Tasks:** Non-repeating bucketed claims (`FOR UPDATE SKIP LOCKED`) against the read-only source dataset, pre-seed `suppression_list` checks, website-first seeding (`hop_depth = 0`), admin `serper_query_rules` with dry-run & spend/request caps, plus keyword/bulk-URL fallbacks.
- **Achieved:** Gate 2 minimum viable implementation is closed in consolidated PR #26: admin-configurable MySQL/PostgreSQL source connector, provider-neutral LLM settings, local discovery ledger and bucket assignment, bounded keyset indexing, atomic claims/lease recovery, and disabled-by-default indexing controls. The MySQL integration fixture TLS/public-key retrieval configuration was corrected in the latest test commit.
- **Closure note:** No further CI run is a separate Gate 2 acceptance gate. PR #26 remains draft and unmerged; engineering closure does not authorize merge, production migration, source indexing, or deployment.
- **Tech:** TypeScript, Node.js, PostgreSQL (`FOR UPDATE SKIP LOCKED`), `mysql2` + `pg` read-only connectors, Serper.dev API.

### Gate 3 — Crawl, Document Extraction & SSRF Guard
- **Tasks:** Continuous `crawlee-daemon` ingestion, HTML email extraction + Cloudflare/obfuscation decoding, binary document parsing (`.pdf`, `.xlsx`/`.xls`, `.csv`) via worker threads, `robots.txt`/rate limits, SSRF/redirect/metadata blocking, and stale-lock reaping.
- **Achieved:** Architecture, parser selection, and memory/size guardrails specified; implementation proceeds independently of Gate 2 closure.
- **What is left:** Build `daemon.ts` and `worker_threads` parsers, enforce DNS/redirect/IP-pinning guards on crawled targets, add size/timeout limits, and run crash/reaper tests.
- **Tech:** Node.js/TypeScript, Crawlee (`CheerioCrawler`), `worker_threads`, `pdf-parse` / `pdfjs-dist`, `xlsx` / `exceljs`, `csv-parse`.

### Gate 4 — Scrubbing, Verification & SearXNG + smolagents Enrichment
- **Tasks:** Local scrubbing (syntax, disposable, trap/role-based filters), DNS MX checks, optional Reacher SMTP check, and enrichment of valid leads via SearXNG + `smolagents` (domain dedup, free-webmail bypass, exact-email-first lookup, dynamic `system_settings` caps/fallbacks).
- **Achieved:** Reference design and `enrichWorker.ts` / FastAPI sidecar blueprint documented; zero-SaaS-cost direction locked.
- **What is left:** Implement and wire `enrichWorker.ts` with DB leases, deploy/verify SearXNG + `smolagents` (and optional Reacher), confirm `NO_PROXY` and quota/timeout fallbacks, and test status updates.
- **Tech:** `email-addresses` / `validator`, `mailchecker`, `dns/promises` (`resolveMx`), Reacher (optional), SearXNG, Python `smolagents` + FastAPI, Ollama / configurable LLM.

### Gate 5 — Filtering, Export, Suppression & Listmonk Push
- **Tasks:** Leads Explorer filtering/search/selection, CSV export, POPIA `suppression_list` exclusions, and idempotent push to Listmonk and `central_campaign_leads`.
- **Achieved:** UI blueprint and sync/suppression requirements documented.
- **What is left:** Build `syncWorker.ts` and missing `/api/*` routes, enforce suppression both pre-sync and pre-send, verify idempotent retries (`synced_at`), and validate CSV export.
- **Tech:** Next.js App Router, PostgreSQL (`extracted_emails`, `suppression_list`, `central_campaign_leads`), Listmonk API/DB integration.

### Gate 6 — Throttled Multi-Sender Dispatch & Feedback Loop
- **Tasks:** Atomic sender rotation across `custom_smtp` and `google_apps_script` within rolling 24h quotas and jitter, pre-send suppression blocking, and `reply-poller` + webhooks pausing sequences and updating `suppression_list` on replies, hard bounces, and unsubscribes.
- **Achieved:** Transport choices and two-plane separation set; blocked pending Gate 1/5 foundations.
- **What is left:** Implement atomic sender reservations, single-client DB transactions in `recordSenderDispatch`, real AES-256-GCM decryption in `relayServer.ts`, idempotent bounce/reply handling, and bounce-to-lead-status (`invalid`) updates.
- **Tech:** Listmonk, Node.js `sender-relay` (`nodemailer`/SMTP, Google Apps Script Web Apps), `reply-poller`, webhook handlers, PostgreSQL (`campaign_senders`, `sender_send_logs`).

### Gate 7 — Crash & Duplicate-Send Recovery
- **Tasks:** Kill workers mid-batch, verify stale-lease recovery and retry/DLQ limits, prove zero dropped seeds/leads and zero duplicate campaign sends, and complete end-to-end MVP & operational checks.
- **Achieved:** CI test workflow concepts and PM2/log-rotation specs drafted.
- **What is left:** Execute fault-injection tests (SIGKILL/restart during claims, enrichment, sync, and relay), verify idempotency keys under concurrency, confirm `pg_dump` restore & **Prometheus + Grafana** monitoring/alerts, and sign off MVP.
- **Tech:** PM2 (`ecosystem.config.js`, `pm2-logrotate`), Prometheus + Grafana, PostgreSQL leases/reaper, GitHub Actions CI + ephemeral Postgres/mocks, `pg_dump`, Nginx/firewall checks.
