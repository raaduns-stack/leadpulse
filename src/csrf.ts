/** Reject cross-origin browser mutations. Requires Origin or Referer; never trusts
 * Sec-Fetch-Site alone because it can be omitted by non-browser clients. */
export function isSameOriginRequest(request: { url: string; headers: Headers }): boolean {
  let expected: string;
  try { expected = new URL(request.url).origin; } catch { return false; }
  const origin = request.headers.get('origin');
  const referer = request.headers.get('referer');
  const candidate = origin || referer;
  if (!candidate) return false;
  try { return new URL(candidate).origin === expected; } catch { return false; }
}
