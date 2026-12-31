import test from 'node:test';
import assert from 'node:assert/strict';
import { isPublicDatabaseAddress, resolvePublicDatabaseHost } from '../../src/sourceNetwork.ts';

test('public address validator rejects loopback, private, link-local and metadata ranges', () => {
  for (const address of ['127.0.0.1', '10.0.0.8', '172.16.0.1', '192.168.1.2', '169.254.169.254', '0.0.0.0', '224.0.0.1', '::1', 'fc00::1', 'fe80::1', 'ff02::1', '::ffff:127.0.0.1']) {
    assert.equal(isPublicDatabaseAddress(address), false, address);
  }
});

test('public address validator accepts globally routable examples', () => {
  assert.equal(isPublicDatabaseAddress('1.1.1.1'), true);
  assert.equal(isPublicDatabaseAddress('8.8.8.8'), true);
  assert.equal(isPublicDatabaseAddress('2606:4700:4700::1111'), true);
});

test('database host resolver pins literal IPs and rejects private literals', async () => {
  const pinned = await resolvePublicDatabaseHost('1.1.1.1');
  assert.equal(pinned.address, '1.1.1.1');
  assert.equal(pinned.family, 4);
  await assert.rejects(() => resolvePublicDatabaseHost('127.0.0.1'), /public IP/);
});
