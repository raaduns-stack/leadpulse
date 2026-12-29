import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import https from 'node:https';

type Address = { address: string; family: number };

function isPublicAddress(address: string): boolean {
  if (isIP(address) === 4) {
    const octets = address.split('.').map(Number);
    const [a,b,c] = octets;
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && (b === 0 || b === 168)) return false;
    if (a === 192 && b === 0 && c === 2) return false;
    if (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) return false;
    if (a === 203 && b === 0 && c === 113) return false;
    return true;
  }
  if (isIP(address) === 6) {
    const value = address.toLowerCase();
    if (value === '::' || value === '::1' || value.startsWith('fc') || value.startsWith('fd') ||
        /^fe[89ab]/.test(value) || value.startsWith('ff') || value.startsWith('2001:db8')) return false;
    const mapped = value.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    return mapped ? isPublicAddress(mapped[1]) : true;
  }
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
