/** Reject cross-origin browser mutations. Requires Origin or Referer; never trusts
 * Sec-Fetch-Site alone because it can be omitted by non-browser clients.
 * When deployed behind the trusted Nginx TLS proxy, compare against its forwarded
 * public origin rather than the private HTTP hop to the Next.js process. */
export function isSameOriginRequest(request: { url: string; headers: Headers }): boolean {
  let expected: string;
  try {
    const requestUrl = new URL(request.url);
    const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
    const forwardedProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
    const host = forwardedHost || request.headers.get('host') || requestUrl.host;
    const protocol = forwardedProto || requestUrl.protocol.replace(':', '');
    if (!host || !/^[a-z][a-z0-9+.-]*$/i.test(protocol)) return false;
    expected = new URL(`${protocol}://${host}`).origin;
  } catch { return false; }
  const origin = request.headers.get('origin');
  const referer = request.headers.get('referer');
  const candidate = origin || referer;
  if (!candidate) return false;
  try { return new URL(candidate).origin === expected; } catch { return false; }
}
