import type { IHttpClient, SendRequestOptions } from '@crawlee/types';
import { ResponseWithUrl } from '@crawlee/http-client';
import { safeFetch } from './ssrfGuard.ts';
export class PinnedHttpClient implements IHttpClient {
  async sendRequest(request: Request, options: SendRequestOptions = {}): Promise<Response> {
    if (options.proxyUrl || options.session?.proxyInfo) throw new Error('Proxy transport is not supported by the pinned HTTP client');
    const method = request.method.toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') throw new Error('Unsupported crawler HTTP method');
    const result = await safeFetch(request.url, { method, headers: Object.fromEntries(request.headers.entries()), timeoutMs: options.timeoutMillis ?? 15_000, signal: options.signal ?? request.signal, maxBytes: 15 * 1024 * 1024 });
    return new ResponseWithUrl(Buffer.from(result.body), { status: result.status, headers: result.headers, url: result.url });
  }
}
