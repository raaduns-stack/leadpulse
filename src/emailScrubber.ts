import { resolveMx } from 'node:dns/promises';
import emailAddresses from 'email-addresses';
import mailchecker from 'mailchecker';

const FREE_WEBMAIL_DOMAINS = new Set([
  'gmail.com','googlemail.com','yahoo.com','yahoo.co.uk','yahoo.co.za','outlook.com',
  'hotmail.com','live.com','msn.com','icloud.com','me.com','aol.com','proton.me',
  'protonmail.com','zoho.com','yandex.com','mail.com',
]);
const TRAP_PREFIXES = new Set([
  'abuse','postmaster','noreply','no-reply','donotreply','do-not-reply','bounce',
  'bounces','mailer-daemon','spam','trap','honeypot','unsubscribe',
]);
const ROLE_PREFIXES = new Set([
  'info','sales','admin','support','contact','hello','enquiries','inquiries','office',
  'reception','billing','accounts','hr','jobs','careers','marketing',
]);

export type ScrubResult =
  | { status: 'junk' | 'invalid'; reason: string; email: string; domain: string }
  | { status: 'mx_valid'; email: string; domain: string };

export function normalizeEmail(value: string): { email: string; domain: string; local: string } | null {
  const email = value.trim().toLowerCase();
  if (!email || email.length > 254 || /[\r\n\0]/.test(email)) return null;
  const parsed = emailAddresses.parseOneAddress(email);
  if (!parsed || parsed.type !== 'mailbox' || parsed.address.toLowerCase() !== email) return null;
  const at = email.lastIndexOf('@');
  const local = email.slice(0, at);
  const domain = email.slice(at + 1).replace(/\.$/, '');
  if (!local || !domain || domain.length > 253 || !domain.includes('.')) return null;
  return { email, domain, local };
}

export async function scrubEmail(value: string, filterRoleBased: boolean): Promise<ScrubResult> {
  const normalized = normalizeEmail(value);
  if (!normalized) return { status: 'invalid', reason: 'invalid_syntax', email: value.trim().toLowerCase(), domain: '' };
  const { email, domain, local } = normalized;
  if (TRAP_PREFIXES.has(local)) return { status: 'junk', reason: 'trap_address', email, domain };
  if (filterRoleBased && ROLE_PREFIXES.has(local)) return { status: 'junk', reason: 'role_address', email, domain };
  if (!mailchecker.isValid(email)) return { status: 'junk', reason: 'disposable_domain', email, domain };
  try {
    const records = await resolveMx(domain);
    if (!records.length) return { status: 'invalid', reason: 'no_mx', email, domain };
  } catch {
    return { status: 'invalid', reason: 'mx_lookup_failed', email, domain };
  }
  return { status: 'mx_valid', email, domain };
}

export function isFreeWebmail(domain: string): boolean {
  return FREE_WEBMAIL_DOMAINS.has(domain.toLowerCase());
}
