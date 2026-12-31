import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSeedUrl } from '../../src/lib/seedUrl.ts';

test('normalizes public URLs while preserving deep links and root origin', () => {
  assert.deepEqual(normalizeSeedUrl(' https://Example.com/team/contact?ref=1#bio '), {
    exactUrl: 'https://example.com/team/contact?ref=1',
    rootUrl: 'https://example.com/',
    domain: 'example.com',
  });
});

test('rejects non-http protocols, credentials and local/private destinations', () => {
  for (const value of [
    'javascript:alert(1)',
    'ftp://example.com/file',
    'https://user:pass@example.com/',
    'http://localhost/admin',
    'http://service.local/',
    'http://127.0.0.1/',
    'http://10.0.0.2/',
    'http://192.168.1.2/',
    'http://[::1]/',
    'not a URL',
  ]) assert.equal(normalizeSeedUrl(value), null, value);
});
