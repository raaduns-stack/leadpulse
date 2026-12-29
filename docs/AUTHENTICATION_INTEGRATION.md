# Authentication & Session Integration Contract

This document defines the authentication, cookie scope, and reverse-proxy authorization contract for LeadPulse and Campaigns.

## Canonical Routes & Session Scope
- Landing portal: `https://leadpulse.uk/`
- Main dashboard: `https://leadpulse.uk/main`
- Campaign centre: `https://leadpulse.uk/campaigns`
- Same-origin central session; cookie domain/path/attributes must be verified against the implementation (`HttpOnly`, `Secure` in production). Do not introduce a Campaigns subdomain.
- Unauthenticated `/api/*` requests must return `401`.

## Nginx Perimeter Auth (`auth_request`)
- `leadpulse.uk/campaigns` enforces central authentication before proxying to Listmonk (`127.0.0.1:9000`). Nginx must preserve `/campaigns` path semantics for static assets, API calls and redirects.
- First-run `/setup` locks once the initial admin account is created.
- Shared SSO/RBAC compatibility with Listmonk's own UI and session cookies must be verified prior to production cutover.
