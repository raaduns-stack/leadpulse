import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveSourceDestination } from '../../src/sourceDestination.ts';

test('blocks private and loopback IP literals by default', async () => {
  await assert.rejects(resolveSourceDestination('127.0.0.1'), /not allowlisted/);
  await assert.rejects(resolveSourceDestination('10.20.30.40'), /not allowlisted/);
  await assert.rejects(resolveSourceDestination('::1'), /not allowlisted/);
  await assert.rejects(resolveSourceDestination('169.254.169.254'), /not allowlisted/);
  await assert.rejects(resolveSourceDestination('fe80::1'), /not allowlisted/);
  await assert.rejects(resolveSourceDestination('::ffff:127.0.0.1'), /not allowlisted/);
});

test('allows public IP literals without an allowlist entry', async () => {
  const result = await resolveSourceDestination('8.8.8.8');
  assert.equal(result.address, '8.8.8.8');
  assert.equal(result.family, 4);
});

test('allows an exact private IP only when server-side allowlisted', async () => {
  const previous = process.env.SOURCE_CONNECTOR_PRIVATE_ALLOWLIST;
  process.env.SOURCE_CONNECTOR_PRIVATE_ALLOWLIST = '10.20.30.40';
  try {
    const result = await resolveSourceDestination('10.20.30.40');
    assert.equal(result.address, '10.20.30.40');
  } finally {
    if (previous === undefined) delete process.env.SOURCE_CONNECTOR_PRIVATE_ALLOWLIST;
    else process.env.SOURCE_CONNECTOR_PRIVATE_ALLOWLIST = previous;
  }
});

test('does not accept partial or suffix hostname allowlist matches', async () => {
  const previous = process.env.SOURCE_CONNECTOR_PRIVATE_ALLOWLIST;
  process.env.SOURCE_CONNECTOR_PRIVATE_ALLOWLIST = '.internal.example';
  try {
    await assert.rejects(resolveSourceDestination('127.0.0.1'), /not allowlisted/);
  } finally {
    if (previous === undefined) delete process.env.SOURCE_CONNECTOR_PRIVATE_ALLOWLIST;
    else process.env.SOURCE_CONNECTOR_PRIVATE_ALLOWLIST = previous;
  }
});
