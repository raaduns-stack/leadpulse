import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeCountryName, normalizedEmail } from '../../src/workers/listmonkSyncCommon.ts';

test('country normalization maps common country codes and aliases to stable names',()=>{
  assert.equal(normalizeCountryName('za'),'South Africa');
  assert.equal(normalizeCountryName('USA'),'United States');
  assert.equal(normalizeCountryName('United States of America'),'United States');
  assert.equal(normalizeCountryName('canada'),'Canada');
  assert.equal(normalizeCountryName(''),'null');
});

test('subscriber email identity is trimmed and case-normalized',()=>{
  assert.equal(normalizedEmail('  ADA@Example.ORG '),'ada@example.org');
  assert.equal(normalizedEmail('not-an-email'),null);
  assert.equal(normalizedEmail(null),null);
});
