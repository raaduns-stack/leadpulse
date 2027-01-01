import test from 'node:test';
import assert from 'node:assert/strict';
import { getListmonkLists, upsertListmonkSubscriber, blockListmonkEmail } from '../../src/services/listmonk.ts';

const env = { LISTMONK_URL: process.env.LISTMONK_URL, LISTMONK_API_USER: process.env.LISTMONK_API_USER, LISTMONK_API_TOKEN: process.env.LISTMONK_API_TOKEN };
function configure() {
  process.env.LISTMONK_URL = 'http://listmonk.test:9000';
  process.env.LISTMONK_API_USER = 'ci-user';
  process.env.LISTMONK_API_TOKEN = 'ci-token';
}
function restore() {
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
}

test('Listmonk list discovery returns active lists only', async () => {
  const original = globalThis.fetch; configure();
  globalThis.fetch = async () => new Response(JSON.stringify({ data: { results: [
    { id: 4, name: 'Active', type: 'private', status: 'active' },
    { id: 5, name: 'Archived', type: 'private', status: 'archived' },
  ] } }), { status: 200 });
  try {
    assert.deepEqual(await getListmonkLists(), [{ id: 4, name: 'Active', type: 'private', status: 'active' }]);
  } finally { globalThis.fetch = original; restore(); }
});

test('existing Listmonk subscriber is patched and added to selected list without replacing memberships', async () => {
  const original = globalThis.fetch; configure(); const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method ?? 'GET', body: init.body ? JSON.parse(String(init.body)) : null });
    if (calls.length === 1) return new Response(JSON.stringify({ data: { results: [{ id: 8, email: 'ada@example.org', status: 'enabled', lists: [{ id: 2, subscription_status: 'confirmed' }] }] } }), { status: 200 });
    return new Response(JSON.stringify({ data: true }), { status: 200 });
  };
  try {
    const id = await upsertListmonkSubscriber({ email: 'ada@example.org', name: 'Ada', listId: 9, attribs: { company: 'Example' } });
    assert.equal(id, 8);
    assert.equal(calls[1].method, 'PATCH');
    assert.equal(calls[2].url.endsWith('/api/subscribers/lists'), true);
    assert.deepEqual(calls[2].body, { ids: [8], action: 'add', target_list_ids: [9], status: 'confirmed' });
  } finally { globalThis.fetch = original; restore(); }
});

test('new Listmonk subscriber is created with the selected list and confirmed subscription', async () => {
  const original = globalThis.fetch; configure(); const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method ?? 'GET', body: init.body ? JSON.parse(String(init.body)) : null });
    if (calls.length === 1) return new Response(JSON.stringify({ data: { results: [] } }), { status: 200 });
    return new Response(JSON.stringify({ data: { id: 21 } }), { status: 200 });
  };
  try {
    assert.equal(await upsertListmonkSubscriber({ email: 'new@example.org', name: 'New Lead', listId: 9, attribs: {} }), 21);
    assert.equal(calls[1].method, 'POST');
    assert.deepEqual(calls[1].body.lists, [9]);
    assert.equal(calls[1].body.preconfirm_subscriptions, true);
  } finally { globalThis.fetch = original; restore(); }
});

test('disabled or unsubscribed Listmonk subscribers are never re-subscribed', async () => {
  const original = globalThis.fetch; configure();
  globalThis.fetch = async () => new Response(JSON.stringify({ data: { results: [{ id: 8, email: 'ada@example.org', status: 'enabled', lists: [{ id: 9, subscription_status: 'unsubscribed' }] }] } }), { status: 200 });
  try {
    await assert.rejects(() => upsertListmonkSubscriber({ email: 'ada@example.org', name: 'Ada', listId: 9, attribs: {} }), /unsubscribed/);
  } finally { globalThis.fetch = original; restore(); }
});

test('email suppression uses Listmonk blocklist endpoint', async () => {
  const original = globalThis.fetch; configure(); const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method ?? 'GET' });
    if (calls.length === 1) return new Response(JSON.stringify({ data: { results: [{ id: 8, email: 'ada@example.org' }] } }), { status: 200 });
    return new Response(JSON.stringify({ data: true }), { status: 200 });
  };
  try {
    await blockListmonkEmail('ada@example.org');
    assert.equal(calls[1].url.endsWith('/api/subscribers/8/blocklist'), true);
    assert.equal(calls[1].method, 'PUT');
  } finally { globalThis.fetch = original; restore(); }
});

test('subscriber sync adds General and country memberships together', async () => {
  const original = globalThis.fetch; configure(); const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method ?? 'GET', body: init.body ? JSON.parse(String(init.body)) : null });
    if (calls.length === 1) return new Response(JSON.stringify({ data: { results: [{ id: 18, email: 'sam@example.org', status: 'enabled', lists: [] }] } }), { status: 200 });
    return new Response(JSON.stringify({ data: true }), { status: 200 });
  };
  try {
    assert.equal(await upsertListmonkSubscriber({ email: 'sam@example.org', name: 'Sam', listIds: [2, 7], attribs: { country: 'Canada' } }), 18);
    assert.equal(calls[1].method, 'PATCH');
    assert.deepEqual(calls[2].body, { ids: [18], action: 'add', target_list_ids: [2, 7], status: 'confirmed' });
  } finally { globalThis.fetch = original; restore(); }
});
