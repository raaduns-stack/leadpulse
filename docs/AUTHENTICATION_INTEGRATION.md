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

## Compatibility gate — not yet verified

Nginx `auth_request` establishes that a request has a valid LeadPulse session, but it does not automatically create a Listmonk user session or transfer LeadPulse RBAC into Listmonk. Before declaring unified login complete, test the exact deployed Listmonk version and determine a supported proxy/session integration that:
1. removes the second login prompt;
2. preserves authorization boundaries (no accidental elevation of readonly/operator users to Listmonk administrator);
3. protects direct access to the Listmonk upstream;
4. handles logout, expiry and revocation consistently;
5. works under the approved same-domain `/campaigns` path and existing Nginx configuration.

If Listmonk cannot satisfy these conditions without a separate identity store or unsafe shared-admin impersonation, stop and present options to the CTO. Do not implement a static injected Listmonk administrator credential as an assumed solution.

## Current implementation status

- LeadPulse central users and DB-backed sessions: implemented on PR #3, pending review.
- Parent-domain cookie for `leadpulse.uk`: implemented on PR #3, pending integration verification.
- PostgreSQL-backed account lockout: implemented on PR #3, pending CI verification.
- Nginx `auth_request` integration: not implemented.
- Listmonk session / RBAC compatibility: not verified.
- `/campaigns` path proxy compatibility: not verified.

No production database migration, Nginx change, Listmonk configuration change or deployment is authorized by this document.
