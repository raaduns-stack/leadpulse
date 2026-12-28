import test from 'node:test';
import assert from 'node:assert/strict';
import { discoverLlmModels, isPublicAddress, testLlmConnection } from '../../src/llmProvider.ts';

test('rejects non-HTTPS endpoints before making a request', async () => {
  await assert.rejects(() => discoverLlmModels('http://127.0.0.1:1234/v1', null), /HTTPS/);
  await assert.rejects(() => testLlmConnection('http://localhost/v1', 'model', null), /HTTPS/);
});

test('rejects private, loopback, link-local, metadata and special-purpose IPv4 addresses', () => {
  for (const address of [
    '0.1.2.3', '10.0.0.1', '100.64.0.1', '127.0.0.1', '169.254.169.254',
    '172.16.0.1', '192.0.2.1', '192.168.1.1', '198.18.0.1', '203.0.113.1', '224.0.0.1',
  ]) assert.equal(isPublicAddress(address), false, address);
});

test('rejects local, mapped, transition and special-purpose IPv6 addresses', () => {
  for (const address of [
    '::', '::1', '::ffff:127.0.0.1', '64:ff9b::a00:1', '100::1',
    '2001:db8::1', '2002:7f00:1::', 'fc00::1', 'fe80::1', 'ff02::1',
  ]) assert.equal(isPublicAddress(address), false, address);
});

test('allows globally routable IPv4 and IPv6 addresses', () => {
  assert.equal(isPublicAddress('1.1.1.1'), true);
  assert.equal(isPublicAddress('2606:4700:4700::1111'), true);
});
