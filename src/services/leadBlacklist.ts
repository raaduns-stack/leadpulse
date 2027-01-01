import type { Pool } from 'pg';

export type BlacklistKind = 'prefix' | 'domain';
export type BlacklistMatch = { kind: BlacklistKind; id: number; pattern: string; reason: string };

export function normalizeBlacklistPattern(value: string, kind: BlacklistKind): string {
  let pattern = value.trim().toLowerCase();
  if (kind === 'domain') {
    pattern = pattern.replace(/^\.+/, '').replace(/\.+$/, '');
    if (pattern.startsWith('.')) pattern = '*' + pattern;
    if (pattern === 'gov') pattern = '*.gov';
    if (!pattern.includes('*') && !pattern.includes('?')) {
      if (!/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/i.test(pattern)) {
        throw new Error('Enter a valid domain or wildcard pattern');
      }
    } else if (!/^[a-z0-9*?.-]+$/i.test(pattern) || pattern.includes('..')) {
      throw new Error('Invalid domain wildcard pattern');
    }
  } else if (!/^[a-z0-9._+*-?]+$/i.test(pattern)) {
    throw new Error('Invalid email prefix pattern');
  }
  if (!pattern || pattern.length > (kind === 'domain' ? 253 : 100)) throw new Error('Invalid blacklist pattern length');
  return pattern;
}

export function matchesBlacklistPattern(value: string, rawPattern: string, kind: BlacklistKind): boolean {
  const candidate = value.trim().toLowerCase().replace(/^\\.+|\\.+$/g, '');
  const pattern = normalizeBlacklistPattern(rawPattern, kind);
  if (!candidate) return false;
  if (pattern === '*') return true;
  if (kind === 'domain' && pattern === '*.gov') {
    return /^[a-z0-9-]+(?:\\.[a-z0-9-]+)*\\.gov(?:\\.[a-z0-9-]+)*$/i.test(candidate);
  }
  const escaped = pattern.replace(/[.+^$(){}|[\\]\\\\]/g, '\\\\export async function findBlacklistMatch');
  const regex = new RegExp('^' + escaped.replace(/\\*/g, '.*').replace(/\\?/g, '.') + '(pool: Pool, email: string, domain?: string): Promise<BlacklistMatch | null> {
  const normalizedEmail = email.trim().toLowerCase();
  const local = normalizedEmail.split('@')[0] ?? '';
  const normalizedDomain = (domain ?? normalizedEmail.split('@')[1] ?? '').trim().toLowerCase();
  const prefix = await pool.query(
    `SELECT id,pattern,reason FROM lead_email_prefix_blacklist
      WHERE active AND public.leadpulse_blacklist_match($1,pattern,'prefix')
      ORDER BY id LIMIT 1`, [local]);
  if (prefix.rows[0]) return { kind: 'prefix', id: Number(prefix.rows[0].id), pattern: prefix.rows[0].pattern, reason: prefix.rows[0].reason };
  const blockedDomain = await pool.query(
    `SELECT id,pattern,reason FROM lead_domain_blacklist
      WHERE active AND public.leadpulse_blacklist_match($1,pattern,'domain')
      ORDER BY id LIMIT 1`, [normalizedDomain]);
  if (blockedDomain.rows[0]) return { kind: 'domain', id: Number(blockedDomain.rows[0].id), pattern: blockedDomain.rows[0].pattern, reason: blockedDomain.rows[0].reason };
  return null;
}
, 'i');
  return regex.test(candidate);
}

export async function findBlacklistMatch(pool: Pool, email: string, domain?: string): Promise<BlacklistMatch | null> {
  const normalizedEmail = email.trim().toLowerCase();
  const local = normalizedEmail.split('@')[0] ?? '';
  const normalizedDomain = (domain ?? normalizedEmail.split('@')[1] ?? '').trim().toLowerCase();
  const prefix = await pool.query(
    `SELECT id,pattern,reason FROM lead_email_prefix_blacklist
      WHERE active AND public.leadpulse_blacklist_match($1,pattern,'prefix')
      ORDER BY id LIMIT 1`, [local]);
  if (prefix.rows[0]) return { kind: 'prefix', id: Number(prefix.rows[0].id), pattern: prefix.rows[0].pattern, reason: prefix.rows[0].reason };
  const blockedDomain = await pool.query(
    `SELECT id,pattern,reason FROM lead_domain_blacklist
      WHERE active AND public.leadpulse_blacklist_match($1,pattern,'domain')
      ORDER BY id LIMIT 1`, [normalizedDomain]);
  if (blockedDomain.rows[0]) return { kind: 'domain', id: Number(blockedDomain.rows[0].id), pattern: blockedDomain.rows[0].pattern, reason: blockedDomain.rows[0].reason };
  return null;
}
