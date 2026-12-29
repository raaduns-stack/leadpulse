import test from 'node:test';
import assert from 'node:assert/strict';
import { isSameOriginRequest } from '../../src/csrf.ts';

const url = 'https://leadspulse.uk/api/auth/logout';

test('accepts matching Origin', () => {
  assert.equal(isSameOriginRequest({ url, headers: new Headers({ origin: 'https://leadspulse.uk' }) }), true);
});

test('accepts matching Referer when Origin is absent', () => {
  assert.equal(isSameOriginRequest({ url, headers: new Headers({ referer: 'https://leadspulse.uk/main' }) }), true);
});

test('rejects cross-origin Origin even when Referer is same-origin', () => {
  assert.equal(isSameOriginRequest({ url, headers: new Headers({ origin: 'https://attacker.example', referer: 'https://leadspulse.uk/main' }) }), false);
});

test('rejects missing and malformed origin metadata', () => {
  assert.equal(isSameOriginRequest({ url, headers: new Headers() }), false);
  assert.equal(isSameOriginRequest({ url, headers: new Headers({ origin: 'not-a-url' }) }), false);
});

test('rejects lookalike hostnames and non-HTTPS origins', () => {
  assert.equal(isSameOriginRequest({ url, headers: new Headers({ origin: 'https://leadspulse.uk.attacker.example' }) }), false);
  assert.equal(isSameOriginRequest({ url, headers: new Headers({ origin: 'http://leadspulse.uk' }) }), false);
});

test('accepts public HTTPS origin behind trusted HTTP reverse proxy', () => {
  const headers = new Headers({
    host: '127.0.0.1:3000',
    'x-forwarded-host': 'leadspulse.uk',
    'x-forwarded-proto': 'https',
    origin: 'https://leadspulse.uk',
  });
  assert.equal(isSameOriginRequest({ url: 'http://127.0.0.1:3000/api/setup', headers }), true);
});

test('rejects cross-origin requests behind reverse proxy', () => {
  const headers = new Headers({
    host: '127.0.0.1:3000',
    'x-forwarded-host': 'leadspulse.uk',
    'x-forwarded-proto': 'https',
    origin: 'https://attacker.example',
  });
  assert.equal(isSameOriginRequest({ url: 'http://127.0.0.1:3000/api/setup', headers }), false);
});
