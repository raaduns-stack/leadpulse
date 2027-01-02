# Email Verification Policy — Source-of-Truth Amendment

**Status:** Approved by CTO, 2 January 2027  
**Scope:** Stage 2A/2B email scrubbing and mailbox verification.  
**Supersedes:** Any earlier specification or reference implementation statement that permits a Reacher `invalid` result by itself to set an extracted lead to `invalid`.

## Authoritative classification rules

1. Local syntax, disposable-domain, trap/blacklist and DNS MX checks remain the first-stage filters. Confirmed local failures retain their existing `junk` or `invalid` outcomes.
2. Reacher remains optional and best-effort. Its positive `valid` and `catch_all` signals may inform verification; its negative `invalid` / `false` / `unsafe` signal is **inconclusive** and MUST NOT, by itself, change a lead to `invalid`.
3. A domain having valid MX records does not prove that an individual mailbox exists. Likewise, an SMTP `250 2.1.5 Recipient OK` response is not proof of final delivery.
4. For Microsoft 365 / Exchange Online and other hosted providers that suppress recipient enumeration, Reacher's negative result must be treated as unknown unless supported by an independent, authoritative rejection. Do not infer mailbox non-existence from Reacher's summary field alone.
5. SMTP verification must use an explicit, non-local identity: EHLO/HELO `leadspulse.uk` and MAIL FROM `postmaster@leadspulse.uk`. These values must be backed by valid forward DNS, SPF policy and matching reverse DNS (PTR) for the production egress IP. If the PTR prerequisite is not met, Reacher remains advisory and must not invalidate leads.
6. Listmonk delivery outcomes, recipient-provider bounces and reply-poller feedback remain the authoritative real-world deliverability loop. Do not mark a lead invalid solely because Reacher cannot verify it.
7. Do not bulk-reclassify existing records as part of deploying this policy. Existing statuses are preserved until independently verified and separately reconciled.

## Implementation requirements

- Configure Reacher with `RCH__HELLO_NAME=leadspulse.uk` and `RCH__FROM_EMAIL=postmaster@leadspulse.uk`.
- Send the same explicit identity in each verification request so request-level defaults cannot silently revert to localhost.
- Map Reacher negative verdicts to an inconclusive result in the enrichment worker; continue the normal processing path without setting `status='invalid'`.
- Keep Reacher HTTP/network failures best-effort; they must not stop local MX/syntax processing.
- Preserve the existing `valid`, `catch_all`, `junk`, `invalid`, and `dead_letter` status meanings outside the Reacher-negative rule above.

## Production DNS prerequisite

The current production egress reverse-DNS records were observed as `mail.binaty.uk` (IPv4) and `mail.iberimedahama.uk` (IPv6), not `leadspulse.uk`. Therefore the configured LeadPulse EHLO identity is not yet reverse-DNS aligned. Hosting-provider PTR changes and matching forward DNS must be completed before treating Reacher SMTP results as authoritative. This DNS prerequisite does not block the safer application classification change above.

## Acceptance checks

- Reacher negative response does not write `status='invalid'`.
- Reacher positive `valid` and `catch_all` behaviour remains intact.
- Reacher HTTP/network failure remains best-effort.
- SMTP identity is explicit and never `localhost`.
- Existing production records are not bulk-updated.
- Unit tests, typecheck, build and production smoke checks pass.
