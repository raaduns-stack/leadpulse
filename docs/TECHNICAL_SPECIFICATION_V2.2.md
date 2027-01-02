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

The following requirements supplement the pipeline summary and are governed by section 5.3 of `LEADPULSE_SOURCE_OF_TRUTH.md`:

- Schedule a normalized base-domain/root URL before path-level seed URLs for the same domain. Only use same-domain path URLs as fallback when the base-domain seed is not available for processing.
- When a crawl discovers another domain, persist it as an independent pending seed. Do not follow or crawl that external domain within the current domain's crawl process.
- Continue discovering and independently queuing external domains. Direct Serper URLs and other explicitly supplied seeds remain eligible independent seeds; do not deduplicate them away solely because their domain already has a seed.
- This is a scheduling and crawl-boundary requirement, not permission to suppress external-domain discovery. Older conflicting descriptions are superseded by the requirements above.
- **Status:** Requirement approved; implementation and production verification are not implied by this specification update.
