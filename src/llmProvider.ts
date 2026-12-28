import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import https from 'node:https';

type Address = { address: string; family: number };

const blockedIpv4 = new BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) blockedIpv4.addSubnet(address, prefix, 'ipv4');

const blockedIpv6 = new BlockList();
for (const [address, prefix] of [
  ['::', 128], ['::1', 128], ['::ffff:0:0', 96], ['64:ff9b::', 96],
  ['64:ff9b:1::', 48], ['100::', 64], ['2001::', 23], ['2001:db8::', 32],
  ['2002::', 16], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8],
] as const) blockedIpv6.addSubnet(address, prefix, 'ipv6');

/** Reject non-global IPv4/IPv6 destinations, including special-purpose and transition ranges. */
export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !blockedIpv4.check(address, 'ipv4');
  if (family === 6) return !blockedIpv6.check(address, 'ipv6');
  return false;
}

function endpoint(baseUrl: string, path: string): URL {
  const base = new URL(baseUrl);
  if (base.protocol !== 'https:' || base.username || base.password) throw new Error('LLM endpoint must use HTTPS');
  base.pathname = `${base.pathname.replace(/\/+$/, '')}/${path}`;
  base.search = '';
  base.hash = '';
  return base;
}

async function requestJson(url: URL, apiKey: string | null, method: 'GET' | 'POST', body?: unknown): Promise<{ status: number; data: unknown }> {
  const addresses = await lookup(url.hostname, { all: true, verbatim: true }) as Address[];
  if (!addresses.length || addresses.some(item => !isPublicAddress(item.address))) throw new Error('LLM endpoint resolves to a non-public address');
  return new Promise((resolve, reject) => {
    const req = https.request(url, {
      method, timeout: 8000, maxHeaderSize: 8192,
      headers: {
        Accept: 'application/json',
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      lookup: ((_hostname: string, options: { all?: boolean }, callback: (error: NodeJS.ErrnoException | null, address: string | Address[], family?: number) => void) => {
        if (options?.all) callback(null, addresses);
        else callback(null, addresses[0].address, addresses[0].family);
      }) as typeof import('node:dns').lookup,
    }, response => {
      const chunks: Buffer[] = [];
      let size = 0;
      response.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > 1024 * 1024) req.destroy(new Error('LLM response exceeded 1 MB'));
        else chunks.push(chunk);
      });
      response.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let data: unknown = null;
        try { data = text ? JSON.parse(text) : null; } catch { data = { message: 'Provider returned non-JSON response' }; }
        resolve({ status: response.statusCode || 502, data });
      });
    });
    req.on('timeout', () => req.destroy(new Error('LLM endpoint timed out')));
    req.on('error', reject);
    if (body !== undefined) req.write(JSON.stringify(body));
    req.end();
  });
}

export async function discoverLlmModels(baseUrl: string, apiKey: string | null): Promise<string[]> {
  const result = await requestJson(endpoint(baseUrl, 'models'), apiKey, 'GET');
  if (result.status < 200 || result.status >= 300) throw new Error(`Provider model listing failed (HTTP ${result.status})`);
  const payload = result.data as { data?: unknown };
  if (!payload || !Array.isArray(payload.data)) throw new Error('Provider response did not contain a models list');
  return payload.data.slice(0, 200).flatMap((item: unknown) => {
    if (!item || typeof item !== 'object' || typeof (item as { id?: unknown }).id !== 'string') return [];
    const id = (item as { id: string }).id;
    return id.length > 0 && id.length <= 200 ? [id] : [];
  });
}

export async function testLlmConnection(baseUrl: string, modelId: string, apiKey: string | null): Promise<void> {
  const url = endpoint(baseUrl, 'chat/completions');
  const result = await requestJson(url, apiKey, 'POST', {
    model: modelId,
    messages: [{ role: 'user', content: 'Reply with OK.' }],
    max_tokens: 5,
    stream: false,
  });
  if (result.status < 200 || result.status >= 300) throw new Error(`Provider test failed (HTTP ${result.status})`);
}
