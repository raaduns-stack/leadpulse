# Technical Specification v2.2 (Living Baseline)

**Authority note:** `LEADPULSE_SOURCE_OF_TRUTH.md` supersedes this document on conflicts.

## Confirmed Routing Contract
- Primary domain: `https://leadspulse.uk` (landing & `/main` dashboard).
- Campaign centre: `https://campaign.leadspulse.uk` (Listmonk on `127.0.0.1:9000` behind Nginx with `auth_request`).
- Shared cookie domain: `.leadspulse.uk`.

## Pipeline & Enrichment Summary
- Read-only discovery source: `trustedg_alpha-marketing-saas.clients` with bucketed `FOR UPDATE SKIP LOCKED` leases.
- Extraction: Crawlee (`CheerioCrawler`) + `worker_threads` (PDF/XLSX/CSV up to 15 MB) with SSRF defenses.
- Enrichment: SearXNG (`127.0.0.1:8080`) + `smolagents` (`127.0.0.1:8090/enrich`) with domain deduplication, free-webmail bypass, exact-email-first lookup, and `NO_PROXY` loopback protection.
- Campaign & relay: Listmonk sync + multi-sender relay (`custom_smtp`, `google_apps_script`) with rolling 24h quotas and transactional pre-send suppression.


## Crawlee Seed Scheduling & Domain Isolation — CTO Decision (2027-01-02)

- `seed_urls.id` remains the primary key; `url` is globally unique across all sources.
- Crawlee queues exactly one normalized root seed per external hostname using `discovery_source = 'crawl_external'`. Repeated links/paths/parents for that normalized domain do not create additional Crawlee seeds; `discovered_from` retains the referring page.
- A Crawlee process follows only links whose hostname exactly matches its seed hostname. External hostnames, including sibling subdomains, are not fetched in that process; each external root seed is processed independently.
- Distinct exact Serper result URLs and other explicitly supplied URLs remain independently crawlable, including document deep links, even when their domain already has a Crawlee external seed. Serper results use `discovery_source = 'serper_result'` and enqueue the exact returned URL only (no additional root URL). They are governed by `UNIQUE(url)`, not the partial unique index on `crawl_external.domain`.
- Migration 020 and its tests implement external-domain uniqueness; migration 021 identifies Serper exact-URL targets and preserves their deep links. Conflicting older notes are superseded by this contract.
- **Status:** CTO-approved for implementation (2027-01-02).
