import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeCountryName, normalizedEmail } from '../../src/workers/listmonkSyncCommon.ts';

test('normalizes common country aliases and ISO-2 codes consistently', () => {
  assert.equal(normalizeCountryName('za'), 'South Africa');
  assert.equal(normalizeCountryName('RSA'), 'South Africa');
  assert.equal(normalizeCountryName('UK'), 'United Kingdom');
  assert.equal(normalizeCountryName('US'), 'United States');
  assert.equal(normalizeCountryName('CA'), 'Canada');
  assert.equal(normalizeCountryName('new-zealand'), 'New Zealand');
});

test('missing country remains unassigned to a country-specific list', () => {
  assert.equal(normalizeCountryName(null), null);
  assert.equal(normalizeCountryName('   '), null);
});

test('normalizes valid subscriber email addresses and rejects malformed values', () => {
  assert.equal(normalizedEmail('  Ada.Lovelace@Example.ORG  '), 'ada.lovelace@example.org');
  assert.equal(normalizedEmail('not-an-email'), null);
  assert.equal(normalizedEmail(null), null);
});
