import test from 'node:test';
import assert from 'node:assert/strict';
import { reserveSender, dispatchMessage } from '../../src/campaign/senderRelay.ts';

test('uncertain campaign dispatches are never automatically reserved again', async () => {
  const calls = [];
  const client = {
    async query(sql) {
      calls.push(String(sql));
      if (String(sql).includes('SELECT r.id,r.status')) return { rowCount: 1, rows: [{ id: 'r1', status: 'uncertain', expires_at: new Date(Date.now()-1000) }] };
      return { rowCount: 0, rows: [] };
    },
    release() {},
  };
  const pool = { connect: async () => client };
  await assert.rejects(() => reserveSender(pool, 'person@example.test', 'message-id-123'), /uncertain.*automatic resend is blocked/);
  assert.ok(calls.some(sql => sql === 'COMMIT'));
});

test('provider failure after dispatch begins leaves an uncertain, non-retryable reservation', async () => {
  const calls = [];
  const client = {
    async query(sql) {
      const q = String(sql); calls.push(q);
      if (q.includes('SELECT status,expires_at')) return { rowCount: 1, rows: [{ status: 'reserved', expires_at: new Date(Date.now()+60000) }] };
      if (q.includes('SELECT 1 FROM suppression_list')) return { rowCount: 0, rows: [] };
      if (q.includes('pg_advisory_lock')) return { rowCount: 1, rows: [] };
      return { rowCount: 1, rows: [] };
    },
    release() {},
  };
  const pool = {
    connect: async () => client,
    query: async (sql, params) => { calls.push(String(sql)); calls.push(params); return { rowCount: 1, rows: [] }; },
  };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('simulated provider timeout'); };
  try {
    const reservation = {
      id: 'reservation-1', idempotencyKey: 'message-id-123', senderId: '1',
      providerType: 'google_apps_script', senderName: 'LeadPulse', senderEmail: 'sender@example.test',
      replyToEmail: null, smtpHost: null, smtpPort: 587, smtpSecure: false, smtpUser: null,
      smtpPassword: null, appsScriptUrl: 'https://script.google.com/macros/s/test/exec',
      appsScriptSecret: 'test-secret', campaignId: 9,
    };
    await assert.rejects(() => dispatchMessage(pool, reservation, { to: 'person@example.test', subject: 'Test', text: 'Test' }), /simulated provider timeout/);
    assert.ok(calls.some(sql => sql.includes("status='dispatching'")));
    assert.ok(calls.some(sql => sql.includes("status='uncertain'")));
  } finally {
    globalThis.fetch = originalFetch;
  }
});
