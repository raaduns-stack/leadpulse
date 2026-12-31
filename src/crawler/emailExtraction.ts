import * as cheerio from 'cheerio';
import emailAddresses from 'email-addresses';

export interface ExtractedEmail {
  email: string;
  source: 'mailto' | 'text' | 'cloudflare';
}

const EMAIL_CANDIDATE = /[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?)+/gi;
const MAX_HTML_BYTES = 2 * 1024 * 1024;

function decodeEntities(value: string): string {
  return value
    .replace(/&commat;|&#64;|&#x40;/gi, '@')
    .replace(/&period;|&#46;|&#x2e;/gi, '.')
    .replace(/&amp;/gi, '&')
    .replace(/&nbsp;/gi, ' ');
}

function normalizeObfuscation(value: string): string {
  return decodeEntities(value)
    .replace(/\s*(?:\[\s*at\s*\]|\(\s*at\s*\)|\s+at\s+)\s*/gi, '@')
    .replace(/\s*(?:\[\s*dot\s*\]|\(\s*dot\s*\)|\s+dot\s+)\s*/gi, '.')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim();
}

function decodeCloudflare(hex: string): string | null {
  if (!/^[0-9a-f]{4,512}$/i.test(hex) || hex.length % 2 !== 0) return null;
  const key = Number.parseInt(hex.slice(0, 2), 16);
  let output = '';
  for (let i = 2; i < hex.length; i += 2) {
    output += String.fromCharCode(Number.parseInt(hex.slice(i, i + 2), 16) ^ key);
  }
  return output;
}

function validEmail(value: string): boolean {
  if (!emailAddresses.parseOneAddress(value)) return false;
  if (value.length > 254 || /[\s<>(),;:"\[\]]/.test(value)) return false;
  const at = value.lastIndexOf('@');
  if (at < 1 || at !== value.indexOf('@')) return false;
  const local = value.slice(0, at);
  const domain = value.slice(at + 1);
  if (local.length > 64 || local.startsWith('.') || local.endsWith('.') || local.includes('..')) return false;
  if (!domain.includes('.') || domain.length > 253) return false;
  return domain.split('.').every((part) => part.length > 0 && part.length <= 63 && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(part));
}

export function extractEmailsFromHtml(html: string): ExtractedEmail[] {
  if (Buffer.byteLength(html, 'utf8') > MAX_HTML_BYTES) throw new Error('HTML input exceeds 2 MiB limit');

  const found = new Map<string, ExtractedEmail>();
  const add = (candidate: string, source: ExtractedEmail['source']) => {
    const normalized = normalizeObfuscation(candidate).replace(/^mailto:/i, '').split(/[?#]/, 1)[0].trim();
    if (!validEmail(normalized)) return;
    const email = normalized.toLowerCase();
    if (!found.has(email)) found.set(email, { email, source });
  };

  for (const match of html.matchAll(/data-cfemail\s*=\s*["']([0-9a-f]+)["']/gi)) {
    const decoded = decodeCloudflare(match[1]);
    if (decoded) add(decoded, 'cloudflare');
  }
  for (const match of html.matchAll(/href\s*=\s*["']mailto:([^"'<>\s]+)["']/gi)) add(match[1], 'mailto');

  const $ = cheerio.load(html);
  $('script,style,noscript').remove();
  const withoutTags = ($.root().html() ?? '').replace(/<[^>]*>/g, ' ');
  const text = normalizeObfuscation(withoutTags);
  for (const match of text.matchAll(EMAIL_CANDIDATE)) add(match[0], 'text');
  return [...found.values()];
}
