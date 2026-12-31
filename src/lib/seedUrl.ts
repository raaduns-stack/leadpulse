import { isIP } from 'node:net';

export function normalizeSeedUrl(input: string): { exactUrl: string; rootUrl: string; domain: string } | null {
  try {
    const url = new URL(input.trim());
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
    const hostname = url.hostname.toLowerCase().replace(/\.$/, '').replace(/^\[|\]$/g, '');
    if (!hostname || hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.local') || isIP(hostname)) return null;
    if (!hostname.includes('.')) return null;
    url.hash = '';
    return { exactUrl: url.toString(), rootUrl: `${url.origin}/`, domain: hostname };
  } catch {
    return null;
  }
}
