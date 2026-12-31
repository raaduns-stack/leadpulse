import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeEmail, isFreeWebmail, scrubEmail } from '../../src/emailScrubber.ts';

test('normalizes valid email addresses and rejects malformed input', () => {
  assert.deepEqual(normalizeEmail(' Person@Example.com '), {
    email: 'person@example.com', domain: 'example.com', local: 'person',
  });
  assert.equal(normalizeEmail('not-an-email'), null);
  assert.equal(normalizeEmail('person@example.com\\r\\nBcc:x@y.com'), null);
});

test('recognizes free webmail providers for domain enrichment bypass', () => {
  assert.equal(isFreeWebmail('gmail.com'), true);
  assert.equal(isFreeWebmail('outlook.com'), true);
  assert.equal(isFreeWebmail('company.example'), false);
});

test('rejects reserved trap addresses before DNS work', async () => {
  const result = await scrubEmail('noreply@example.com', false);
  assert.equal(result.status, 'junk');
  assert.equal(result.reason, 'trap_address');
});

test('role-based filtering follows the admin setting', async () => {
  const result = await scrubEmail('sales@example.com', true);
  assert.equal(result.status, 'junk');
  assert.equal(result.reason, 'role_address');
});
