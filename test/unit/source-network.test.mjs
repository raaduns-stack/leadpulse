import test from 'node:test';
import assert from 'node:assert/strict';
import { isPublicDatabaseAddress, resolvePublicDatabaseHost } from '../../src/sourceNetwork.ts';

test('address validator rejects prohibited IPv4 and IPv6 ranges', () => {
  for (const address of [
    '0.0.0.0', '10.0.0.8', '100.64.0.1', '127.0.0.1', '169.254.169.254',
    '172.16.0.1', '192.0.0.8', '192.168.1.2', '198.18.0.1', '198.51.100.1',
    '203.0.113.1', '224.0.0.1', '240.0.0.1', '::', '::1', 'fc00::1',
    'fe80::1', 'ff02::1', '2001:0000::1', '2001:0200::1', '2001:db8::1',
    '2001:10::1', '2002::1', '3fff::1', '::ffff:127.0.0.1'
  ]) assert.equal(isPublicDatabaseAddress(address), false, address);
});

test('address validator accepts ordinary global-unicast addresses', () => {
  for (const address of ['1.1.1.1', '8.8.8.8', '2606:4700:4700::1111', '2001:4860:4860::8888']) {
    assert.equal(isPublicDatabaseAddress(address), true, address);
  }
});

test('literal public IPs are pinned and private literals require hostname allowlisting', async () => {
  const pinned = await resolvePublicDatabaseHost('1.1.1.1');
  assert.deepEqual(pinned, { address: '1.1.1.1', family: 4, servername: '' });
  await assert.rejects(() => resolvePublicDatabaseHost('127.0.0.1'), /permitted public or explicitly allowlisted/);
});

test('resolver rejects mixed public/private answers even for an allowlisted hostname', async () => {
  const prior = process.env.SOURCE_DB_ALLOWED_PRIVATE_HOSTS;
  process.env.SOURCE_DB_ALLOWED_PRIVATE_HOSTS = 'db.internal';
  try {
    await assert.rejects(
      () => resolvePublicDatabaseHost('db.internal', async () => [
        { address: '10.0.0.5', family: 4 }, { address: '8.8.8.8', family: 4 }
      ]),
      /permitted public or explicitly allowlisted/
    );
  } finally {
    if (prior === undefined) delete process.env.SOURCE_DB_ALLOWED_PRIVATE_HOSTS;
    else process.env.SOURCE_DB_ALLOWED_PRIVATE_HOSTS = prior;
  }
});

test('exact allowlisted private hostname is pinned and retains TLS servername', async () => {
  const prior = process.env.SOURCE_DB_ALLOWED_PRIVATE_HOSTS;
  process.env.SOURCE_DB_ALLOWED_PRIVATE_HOSTS = 'db.internal';
  try {
    const pinned = await resolvePublicDatabaseHost('db.internal', async hostname => {
      assert.equal(hostname, 'db.internal');
      return [{ address: '10.0.0.5', family: 4 }];
    });
    assert.deepEqual(pinned, { address: '10.0.0.5', family: 4, servername: 'db.internal' });
  } finally {
    if (prior === undefined) delete process.env.SOURCE_DB_ALLOWED_PRIVATE_HOSTS;
    else process.env.SOURCE_DB_ALLOWED_PRIVATE_HOSTS = prior;
  }
});

test('non-allowlisted private DNS answers and invalid resolver answers are rejected', async () => {
  await assert.rejects(
    () => resolvePublicDatabaseHost('private.example', async () => [{ address: '10.0.0.5', family: 4 }]),
    /permitted public or explicitly allowlisted/
  );
  await assert.rejects(
    () => resolvePublicDatabaseHost('invalid.example', async () => [{ address: 'not-an-ip', family: 4 }]),
    /invalid DNS answer/
  );
});

test('DNS resolution is performed once and the selected IP is returned for pinning', async () => {
  let calls = 0;
  const pinned = await resolvePublicDatabaseHost('public.example', async hostname => {
    calls += 1;
    assert.equal(hostname, 'public.example');
    return [{ address: '1.1.1.1', family: 4 }, { address: '8.8.8.8', family: 4 }];
  });
  assert.equal(calls, 1);
  assert.equal(pinned.address, '1.1.1.1');
  assert.equal(pinned.servername, 'public.example');
});
