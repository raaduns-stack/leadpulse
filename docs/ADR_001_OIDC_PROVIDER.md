# ADR-001: LeadPulse OIDC Provider for Campaigns SSO

- Status: PROPOSED — implementation gate; CTO acceptance required before production enablement
- Date: 2026-12-28
- Scope: LeadPulse identity integration with the Listmonk-backed `/campaigns` portal

## Context

The binding product requirement is one LeadPulse identity and one login experience for `/main` and `/campaigns`. Technical Specification v2.2 section 6.3 defines a central authentication gateway, a shared parent-domain HttpOnly/Secure cookie and Nginx `auth_request`. The approved database topology is one persistent PostgreSQL application database.

Current LeadPulse code implements a browser session JWT and PostgreSQL-backed sessions. It is not an OpenID Connect Provider. Current Listmonk documentation supports OIDC SSO, user auto-creation and role mapping. Listmonk displays its exact redirect URI in Settings → Security → OIDC; that URI, including any root path, must be registered exactly.

## Proposed decision

Use the maintained `oidc-provider` Node.js library (current major line v9) as the protocol implementation, rather than hand-writing OAuth/OIDC endpoints or reusing LeadPulse's browser session JWT as an ID token.

- Pin and review an exact package version in the lockfile before implementation.
- Configure only Authorization Code flow with PKCE (S256), confidential client authentication, exact redirect URI allow-listing, fixed issuer, and minimal scopes/claims.
- Disable dynamic client registration, implicit/hybrid flows, password/direct-access grants and unused features.
- Register Listmonk as a single confidential OIDC client. Store its client secret in a service-owned environment file or deployment secret, never in source control.
- Persist provider grants, authorization codes, refresh/access tokens and interaction state through a PostgreSQL adapter in the existing approved application database. No in-memory production adapter and no second database.
- Integrate the provider's login interaction with the existing LeadPulse login/session authority. A valid active LeadPulse session may satisfy the interaction; otherwise redirect to the existing LeadPulse login and resume the OIDC transaction safely.
- Resolve user identity and roles from the authoritative `users` / `user_sessions` records at issuance time. Do not trust role values supplied by the browser or stale JWT claims.
- Expose only the minimum verified identity and role claims needed by Listmonk. Map roles to least privilege; never map operator/readonly to Super Admin.
- Keep Listmonk API credentials separate from user authentication.

## Runtime integration constraint

The application currently uses Next.js 15 route handlers and does not have a Connect/Express server. The `oidc-provider` library is a mountable/standalone Node provider, so integration must not assume it can be mounted directly as a Next.js route handler.

Preferred implementation boundary: a separately supervised internal OIDC Node service using the same repository and shared auth/database modules, bound only to loopback/private networking. Nginx exposes the fixed issuer path on `https://leadpulse.uk`; the service is not directly reachable publicly. This is a process/runtime decision and must be reflected in the eventual deployment manifest. Do not add PM2 configuration until actual entrypoints and startup/health behavior are implemented and tested.

## Required security controls

1. HTTPS-only fixed issuer and exact client redirect URI matching.
2. Authorization Code + PKCE S256; cryptographically random state and nonce with strict one-time validation.
3. Client authentication; no wildcard redirect URIs or open redirects.
4. Asymmetric signing keys with rotation/JWKS overlap; private keys held outside Git and protected at rest.
5. PostgreSQL-backed durable adapter; atomic one-time code redemption and replay rejection.
6. Consent/interaction policy explicitly scoped to the first-party Listmonk client.
7. Active-user and active-session checks before issuing claims; role sourced from PostgreSQL.
8. Logout and revocation behavior explicitly tested. OIDC RP-initiated logout is disabled by default in Listmonk and must be configured deliberately.
9. No access tokens, refresh tokens, authorization codes, passwords, client secrets or raw PII in logs.
10. Rate limits and abuse controls on authorization/login endpoints.

## Compatibility and acceptance gates

- Pin an exact Listmonk release and record its build/version.
- Obtain the exact callback URL from Listmonk settings and register it byte-for-byte.
- Prove first-party SSO, existing-user matching by verified email, new-user provisioning and least-privilege role mapping.
- Verify role mapping for existing accounts as well as first-time SSO accounts; default role must not be privileged.
- Verify issuer, audience, signature, state, nonce, PKCE and code replay rejection.
- Verify session expiry, user deactivation, DB session revocation, provider logout and Listmonk RP-initiated logout behavior.
- Verify `/campaigns` path-prefix handling for static assets, API requests, redirects and OIDC callback; use Listmonk's exact configured root URL.
- Verify direct Listmonk upstream access is blocked.
- Prove Listmonk schema/migrations can coexist with the single approved PostgreSQL database, existing owner/roles/grants and backup/restore procedures. Do not create roles/schemas/grants or run migrations until this review is complete.
- Add automated integration tests using an ephemeral CI PostgreSQL service only; production remains the only persistent application DB.

## Alternatives considered

1. Hand-written OIDC provider: rejected due unnecessary protocol/security implementation risk.
2. Reuse LeadPulse HS256 browser JWT as an OIDC ID token: rejected; it does not implement OIDC discovery, client authentication, authorization flow, nonce/state, code exchange or JWKS.
3. Inject a shared Listmonk administrator credential at Nginx: rejected; does not provide proper per-user identity/RBAC and creates a privileged credential boundary.
4. External identity platform (e.g. Keycloak/Authentik): technically possible, but adds another identity service and operational surface; conflicts with LeadPulse as sole identity authority unless CTO explicitly revises the product requirement.

## Consequences / unresolved decisions

- OIDC provider persistence adapter and service runtime need implementation and security tests.
- The single-database Listmonk compatibility gate remains a hard blocker; no second database is permitted.
- Exact Listmonk release, callback URL, role claim semantics and root-path behavior are not yet verified.
- This ADR is a proposed implementation direction, not authorization to deploy, change production infrastructure, or apply migrations.
