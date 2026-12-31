# Authentication & Session Integration Contract

This document defines the authentication, cookie scope, and reverse-proxy authorization contract for LeadPulse and Campaigns.

## Canonical Hosts & Cookie Scope
- Primary portal & dashboard: `https://leadspulse.uk` (`/main`)
- Campaign centre: `https://campaigns.leadspulse.uk`
- Session cookie domain: `.leadspulse.uk` (`HttpOnly`, `SameSite=Lax`, `Secure` in production)
- Unauthenticated `/api/*` requests must return `401`.

## Nginx Perimeter Auth (`auth_request`)
- `campaigns.leadspulse.uk` enforces authentication via Nginx `auth_request` against LeadPulse's session verification endpoint before proxying to Listmonk (`127.0.0.1:9000`).
- First-run `/setup` locks once the initial admin account is created.
- Shared SSO/RBAC compatibility with Listmonk's own UI and session cookies must be verified prior to production cutover.
