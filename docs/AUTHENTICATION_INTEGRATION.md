# Unified LeadPulse and Campaigns Authentication

## Binding product requirement

LeadPulse and the Listmonk-backed Campaigns portal use one LeadPulse identity and one login experience. Users authenticate at the central LeadPulse auth gateway; navigation between `/main` and `/campaigns` must not require a second username/password prompt.

This requirement is defined in Technical Specification v2.2, section 6.3 (Unified Authentication / Single Login Experience): a shared parent-domain HttpOnly, Secure session cookie and Nginx `auth_request` validation at the reverse-proxy boundary.

## Required behavior

- LeadPulse owns user identities, password hashes, roles, session issuance, expiry and revocation in the single approved production application database.
- The session cookie is HttpOnly, Secure in production, SameSite=Lax, Path=/ and scoped to `.leadpulse.uk` (host-only behavior in non-production).
- Nginx validates the session with the central auth endpoint before proxying protected Campaigns requests.
- Campaigns must not expose a second independent user/password login to LeadPulse users.
- Listmonk's API credential is a server-to-server integration secret only; it is not a user identity or a substitute for central session authentication.
- Do not introduce a separate Listmonk PostgreSQL database. Listmonk compatibility with the approved single application database must be proven before schema/runtime changes.

## Supported integration path — OIDC

Current Listmonk documentation confirms native OpenID Connect SSO, automatic user creation from SSO, and role mapping. This is the preferred integration path over proxy-injected Listmonk credentials.

- LeadPulse remains the authoritative identity provider and credential/session authority.
- LeadPulse must expose a standards-compliant OIDC provider implementation (discovery metadata, authorization endpoint, token endpoint, JWKS, userinfo, signing keys, issuer/client validation, state/nonce handling, and Authorization Code flow). Existing LeadPulse HS256 browser session JWTs are not an OIDC provider and must not be reused as OIDC ID tokens.
- Listmonk is configured as an OIDC relying party/client against the LeadPulse issuer. Its OIDC auto-create behavior may create a local authorization/profile record keyed by the verified email; this is a downstream shadow account, not an independent credential authority. Password login for Campaigns must not be the user-facing path.
- Map LeadPulse roles to least-privilege Listmonk roles. Never map operator/readonly users to Super Admin. Confirm mapping semantics for existing users as well as first-time SSO users.
- Keep Listmonk API credentials separate and server-to-server only.
- Nginx still protects the `/campaigns` upstream and enforces the approved same-domain path; OIDC callback URLs must include the path prefix if Listmonk is mounted there.

## Compatibility gate — not yet verified

Before implementation is accepted, test the exact pinned Listmonk release and prove:
1. one LeadPulse login permits Campaigns access without a second password prompt;
2. existing LeadPulse accounts are mapped to correct least-privilege Listmonk roles;
3. new SSO users are provisioned only with the intended role;
4. logout, expiry and revocation behavior is documented and tested (OIDC RP-initiated logout is configurable but disabled by default in Listmonk docs);
5. direct access to Listmonk upstream is blocked;
6. OIDC discovery, redirect URI, issuer, audience, state and nonce validation pass;
7. `/campaigns` base-path assets, APIs, redirects and callback URLs work;
8. Listmonk's PostgreSQL schema can coexist with the CTO-approved single application database and existing ownership/grants.

Do not implement a static injected Listmonk administrator credential or a second password database as a shortcut. If the OIDC provider or single-database compatibility cannot meet these conditions, stop and present options to the CTO.

## Current implementation status

- LeadPulse central users and DB-backed sessions: implemented on PR #3, pending review.
- Parent-domain cookie for `leadpulse.uk`: implemented on PR #3, pending integration verification.
- PostgreSQL-backed account lockout: implemented on PR #3, pending CI verification.
- Nginx `auth_request` integration: not implemented.
- Listmonk session / RBAC compatibility: not verified.
- `/campaigns` path proxy compatibility: not verified.

No production database migration, Nginx change, Listmonk configuration change or deployment is authorized by this document.
