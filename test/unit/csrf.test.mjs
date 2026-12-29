import test from 'node:test';
import assert from 'node:assert/strict';
import { isSameOriginRequest } from '../../src/csrf.ts';

const url = 'https://leadpulse.uk/api/auth/logout';

test('accepts matching Origin', () => {
  assert.equal(isSameOriginRequest({ url, headers: new Headers({ origin: 'https://leadpulse.uk' }) }), true);
});

test('accepts matching Referer when Origin is absent', () => {
  assert.equal(isSameOriginRequest({ url, headers: new Headers({ referer: 'https://leadpulse.uk/main' }) }), true);
});

test('rejects cross-origin Origin even when Referer is same-origin', () => {
  assert.equal(isSameOriginRequest({ url, headers: new Headers({ origin: 'https://attacker.example', referer: 'https://leadpulse.uk/main' }) }), false);
});

test('rejects missing and malformed origin metadata', () => {
  assert.equal(isSameOriginRequest({ url, headers: new Headers() }), false);
  assert.equal(isSameOriginRequest({ url, headers: new Headers({ origin: 'not-a-url' }) }), false);
});

test('rejects lookalike hostnames and non-HTTPS origins', () => {
  assert.equal(isSameOriginRequest({ url, headers: new Headers({ origin: 'https://leadpulse.uk.attacker.example' }) }), false);
  assert.equal(isSameOriginRequest({ url, headers: new Headers({ origin: 'http://leadpulse.uk' }) }), false);
});
