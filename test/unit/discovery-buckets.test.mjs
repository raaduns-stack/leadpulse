import test from 'node:test';
import assert from 'node:assert/strict';
import { recordBucket } from '../../src/discovery/buckets.ts';

test('record bucket assignment is deterministic for numeric and string IDs', () => {
  assert.equal(recordBucket('123456789'), recordBucket(123456789));
  assert.equal(recordBucket('123456789'), recordBucket(123456789n));
});

test('record bucket assignment stays within the configured range', () => {
  for (const id of ['1', '2', '3', '999999999999999999']) {
    const bucket = recordBucket(id);
    assert.ok(bucket >= 0 && bucket < 1024);
  }
});

test('record bucket assignment rejects invalid IDs and bucket counts', () => {
  for (const id of ['', '0', '-1', '1.5', 'abc']) {
    assert.throws(() => recordBucket(id));
  }
  assert.throws(() => recordBucket('1', 0));
  assert.throws(() => recordBucket('1', 32769));
});
