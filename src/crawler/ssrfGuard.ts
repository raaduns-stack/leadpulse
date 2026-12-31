import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { Agent, fetch } from 'undici';
import ipaddr from 'ipaddr.js';

type Resolver = (hostname: string) => Promise<Array<{ address: string; family: number }>>;
const defaultResolver: Resolver = async hostname => lookup(hostname, { all: true, verbatim: true });
function isPublic(address: string): boolean {
  try {
    let parsed = ipaddr.parse(address);
    if (parsed.kind() === 'ipv6' && 'isIPv4MappedAddress' in parsed && parsed.isIPv4MappedAddress()) parsed = parsed.toIPv4Address();
    return parsed.range() === 'unicast';
  } catch { return false; }
}
export async function resolvePublicTarget(hostname: string, resolver: Resolver = defaultResolver): Promise<{ address: string; family: 4 | 6 }> {
  if (isIP(hostname)) {
    if (!isPublic(hostname)) throw new Error('Blocked non-public destination');
    return { address: hostname, family: isIP(hostname) as 4 | 6 };
  }
  const answers = await resolver(hostname);
  if (!answers.length || answers.some(a => !isPublic(a.address))) throw new Error('Blocked non-public or mixed DNS destination');
  const selected = answers[0];
  return { address: selected.address, family: selected.family as 4 | 6 };
}
export async function safeFetch(input: string | URL, options: { method?: string; headers?: Record<string, string>; maxBytes?: number; timeoutMs?: number; maxRedirects?: number; resolver?: Resolver; signal?: AbortSignal; allowNonStandardPorts?: boolean } = {}): Promise<{ status: number; headers: Record<string, string>; body: Uint8Array; url: string }> {
  let url = new URL(input);
  const method = (options.method || 'GET').toUpperCase();
  const maxBytes = options.maxBytes ?? 5 * 1024 * 1024;
  const timeout = options.timeoutMs ?? 15_000;
  if (!['GET', 'HEAD'].includes(method)) throw new Error('Unsupported HTTP method');
  for (let hop = 0; hop <= (options.maxRedirects ?? 5); hop++) {
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Blocked URL');
    const expectedPort = url.protocol === 'https:' ? '443' : '80';
    if (url.port && url.port !== expectedPort && options.allowNonStandardPorts !== true) throw new Error('Blocked destination port');
    const pinned = await resolvePublicTarget(url.hostname, options.resolver);
    const agent = new Agent({ connect: { lookup: (_host, opts, cb) => opts?.all ? cb(null, [{ address: pinned.address, family: pinned.family }]) : cb(null, pinned.address, pinned.family), servername: url.hostname } });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    const abort = () => controller.abort();
    options.signal?.addEventListener('abort', abort, { once: true });
    try {
      const response = await fetch(url, { method, headers: options.headers, redirect: 'manual', dispatcher: agent, signal: controller.signal });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get('location');
        if (!location) throw new Error('Redirect without location');
        if (hop >= (options.maxRedirects ?? 5)) throw new Error('Redirect limit exceeded');
        url = new URL(location, url);
        continue;
      }
      const length = Number(response.headers.get('content-length') || 0);
      if (length > maxBytes) throw new Error('Response exceeds byte limit');
      const headers = Object.fromEntries(response.headers.entries());
      if (method === 'HEAD') return { status: response.status, headers, body: new Uint8Array(), url: url.href };
      const reader = response.body?.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      if (reader) while (true) {
        const part = await reader.read();
        if (part.done) break;
        total += part.value.byteLength;
        if (total > maxBytes) { await reader.cancel(); throw new Error('Response exceeds byte limit'); }
        chunks.push(part.value);
      }
      const body = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.byteLength; }
      return { status: response.status, headers, body, url: url.href };
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', abort);
      await agent.close();
    }
  }
  throw new Error('Redirect limit exceeded');
}
