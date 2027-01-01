export type ListmonkList = { id: number; name: string; type: string; status?: string; subscriber_count?: number };
type ListmonkSubscriber = { id: number; email: string; name?: string; status?: string; lists?: Array<{ id: number; subscription_status?: string }> };
type ListmonkEnvelope<T> = { data?: T };

function config() {
  const base = process.env.LISTMONK_URL;
  const username = process.env.LISTMONK_API_USER;
  const token = process.env.LISTMONK_API_TOKEN;
  if (!base || !username || !token) throw new Error('Listmonk integration is not configured');
  const url = new URL(base);
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Invalid Listmonk URL');
  return { base: url, authorization: `token ${username}:${token}` };
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const { base, authorization } = config();
  const response = await fetch(new URL(path, base), {
    ...init,
    headers: { authorization, ...(init.body ? { 'content-type': 'application/json' } : {}), ...init.headers },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error('Listmonk API returned HTTP ' + response.status);
  const body = await response.json() as ListmonkEnvelope<T>;
  return body.data as T;
}

export async function getListmonkLists(): Promise<ListmonkList[]> {
  const data = await request<{ results?: ListmonkList[] }>('/api/lists?per_page=all');
  return (data?.results ?? []).filter(list => Number.isSafeInteger(list.id) && list.status !== 'archived');
}


const ensuredListIds = new Map<string, number>();

export async function ensureListmonkList(name: string): Promise<number> {
  const normalized = name.trim();
  if (!normalized) throw new Error('List name is required');
  const cacheKey = normalized.toLowerCase();
  const cached = ensuredListIds.get(cacheKey);
  if (cached) return cached;
  const find = async () => (await getListmonkLists()).find(list => list.name.trim().toLowerCase() === normalized.toLowerCase());
  const existing = await find();
  if (existing) { ensuredListIds.set(cacheKey, existing.id); return existing.id; }
  try {
    const created = await request<ListmonkList>('/api/lists', { method: 'POST', body: JSON.stringify({ name: normalized, description: 'LeadPulse subscriber segment: ' + normalized }) });
    if (!created || !Number.isSafeInteger(created.id)) throw new Error('Listmonk did not return a valid list ID');
    ensuredListIds.set(cacheKey, created.id);
    return created.id;
  } catch (error) {
    const raced = await find();
    if (raced) { ensuredListIds.set(cacheKey, raced.id); return raced.id; }
    throw error;
  }
}
export async function assertListmonkList(listId: number): Promise<void> {
  const list = await request<ListmonkList>('/api/lists/' + listId);
  if (!list || list.id !== listId || list.status === 'archived') throw new Error('Selected Listmonk list is unavailable');
}

export async function upsertListmonkSubscriber(input: {
  email: string; name: string; listId?: number; listIds?: number[]; attribs: Record<string, string | number | null>;
}): Promise<number> {
  const listIds = [...new Set(input.listIds ?? (input.listId ? [input.listId] : []))];
  if (!listIds.length || listIds.some(id => !Number.isSafeInteger(id) || id < 1)) throw new Error('At least one valid Listmonk list is required');
  const email = input.email.trim().toLowerCase();
  const search = new URLSearchParams({ search: email, per_page: '100' });
  const found = await request<{ results?: ListmonkSubscriber[] }>('/api/subscribers?' + search.toString());
  const subscriber = (found?.results ?? []).find(item => item.email?.toLowerCase() === email);
  if (subscriber) {
    if (subscriber.status === 'disabled' || subscriber.status === 'blocklisted' || subscriber.lists?.some(list => listIds.includes(list.id) && list.subscription_status === 'unsubscribed')) throw new Error('Subscriber is already disabled, blocklisted, or unsubscribed from a target list');
    await request('/api/subscribers/' + subscriber.id, { method: 'PATCH', body: JSON.stringify({ name: input.name || email, attribs: input.attribs }) });
    await request('/api/subscribers/lists', { method: 'PUT', body: JSON.stringify({ ids: [subscriber.id], action: 'add', target_list_ids: listIds, status: 'confirmed' }) });
    return subscriber.id;
  }
  try {
    const created = await request<{ id: number }>('/api/subscribers', { method: 'POST', body: JSON.stringify({ email, name: input.name || email, status: 'enabled', lists: listIds, attribs: input.attribs, preconfirm_subscriptions: true }) });
    return created.id;
  } catch (error) {
    const retry = await request<{ results?: ListmonkSubscriber[] }>('/api/subscribers?' + search.toString());
    const raced = (retry?.results ?? []).find(item => item.email?.toLowerCase() === email);
    if (!raced || raced.status === 'disabled' || raced.status === 'blocklisted' || raced.lists?.some(list => listIds.includes(list.id) && list.subscription_status === 'unsubscribed')) throw error;
    await request('/api/subscribers/lists', { method: 'PUT', body: JSON.stringify({ ids: [raced.id], action: 'add', target_list_ids: listIds, status: 'confirmed' }) });
    return raced.id;
  }
}
export async function blockListmonkEmail(email: string): Promise<void> {
  const search = new URLSearchParams({ search: email, per_page: '100' });
  const found = await request<{ results?: ListmonkSubscriber[] }>('/api/subscribers?' + search.toString());
  const subscriber = (found?.results ?? []).find(item => item.email?.toLowerCase() === email.toLowerCase());
  if (subscriber) await request('/api/subscribers/' + subscriber.id + '/blocklist', { method: 'PUT' });
}

export async function blockListmonkDomain(domain: string): Promise<void> {
  const ids: number[] = [];
  let page = 1;
  let total = 0;
  do {
    const search = new URLSearchParams({ search: domain, per_page: '100', page: String(page) });
    const found = await request<{ results?: ListmonkSubscriber[]; total?: number }>('/api/subscribers?' + search.toString());
    const rows = found?.results ?? [];
    total = Number(found?.total ?? rows.length);
    for (const subscriber of rows) {
      if (subscriber.email?.toLowerCase().endsWith('@' + domain.toLowerCase())) ids.push(subscriber.id);
    }
    page++;
  } while ((page - 1) * 100 < total && page <= 100);
  for (let i = 0; i < ids.length; i += 100) {
    await request('/api/subscribers/blocklist', { method: 'PUT', body: JSON.stringify({ ids: ids.slice(i, i + 100) }) });
  }
}
