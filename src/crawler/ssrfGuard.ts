import { Agent, fetch } from 'undici';
import { resolvePublicDatabaseHost, type SourceDnsResolver } from '../sourceNetwork.ts';

export async function resolvePublicTarget(hostname: string, resolver?: SourceDnsResolver): Promise<{ address: string; family: 4 | 6; servername?: string }> {
  try {
    const resolved = await resolvePublicDatabaseHost(hostname, resolver);
    return { address: resolved.address, family: resolved.family, ...(resolved.servername ? { servername: resolved.servername } : {}) };
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'destination policy rejected the host';
    throw new Error(`Blocked destination: ${reason}`);
  }
}

export async function safeFetch(input: string | URL, options: { method?: string; headers?: Record<string, string>; maxBytes?: number; timeoutMs?: number; maxRedirects?: number; resolver?: SourceDnsResolver; signal?: AbortSignal } = {}): Promise<{ status: number; headers: Record<string, string>; body: Uint8Array; url: string }> {
  let url = new URL(input);
  const method = (options.method || 'GET').toUpperCase();
  const maxBytes = options.maxBytes ?? 5 * 1024 * 1024;
  const timeout = options.timeoutMs ?? 15_000;
  if (!['GET', 'HEAD'].includes(method)) throw new Error('Unsupported HTTP method');
  for (let hop = 0; hop <= (options.maxRedirects ?? 5); hop++) {
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Blocked URL');
    const pinned = await resolvePublicTarget(url.hostname, options.resolver);
    const agent = new Agent({ connect: { lookup: (_host, opts, cb) => opts?.all ? cb(null, [{ address: pinned.address, family: pinned.family }]) : cb(null, pinned.address, pinned.family), ...(pinned.servername ? { servername: pinned.servername } : {}) } });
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
