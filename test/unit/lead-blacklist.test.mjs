import test from 'node:test';
import assert from 'node:assert/strict';
import { matchesBlacklistPattern, normalizeBlacklistPattern } from '../../src/services/leadBlacklist.ts';

test('normalizes government suffix shortcut and matches country variants', () => {
  assert.equal(normalizeBlacklistPattern('.gov', 'domain'), '*.gov');
  for (const domain of ['company.gov', 'company.gov.uk', 'company.gov.ca', 'department.city.gov.za']) {
    assert.equal(matchesBlacklistPattern(domain, '.gov', 'domain'), true, domain);
  }
  for (const domain of ['company.com', 'companygov.com', 'gov.example.com']) {
    assert.equal(matchesBlacklistPattern(domain, '.gov', 'domain'), false, domain);
  }
});

test('domain wildcard matching respects label boundaries', () => {
  assert.equal(matchesBlacklistPattern('mail.example.com', '*.example.com', 'domain'), true);
  assert.equal(matchesBlacklistPattern('example.com', '*.example.com', 'domain'), false);
  assert.equal(matchesBlacklistPattern('myexample.com', '*.example.com', 'domain'), false);
  assert.equal(matchesBlacklistPattern('company.gov.uk', '*.gov.*', 'domain'), true);
  assert.equal(matchesBlacklistPattern('company.gov', '*.gov.*', 'domain'), false);
});

test('prefix wildcards match local parts across domains', () => {
  assert.equal(matchesBlacklistPattern('noreply', 'no*', 'prefix'), true);
  assert.equal(matchesBlacklistPattern('no-reply', 'no*', 'prefix'), true);
  assert.equal(matchesBlacklistPattern('mytestuser', '*test*', 'prefix'), true);
  assert.equal(matchesBlacklistPattern('hello', 'no*', 'prefix'), false);
  assert.equal(matchesBlacklistPattern('NOREPLY', 'noreply', 'prefix'), true);
});
