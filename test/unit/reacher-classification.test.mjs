import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeReacherVerdict } from '../../src/lib/reacherClassification.ts';

test('Reacher positive verdict remains valid', () => {
  for (const value of ['safe', 'valid', 'true']) assert.equal(normalizeReacherVerdict(value), 'valid');
});

test('Reacher catch-all verdict remains catch_all', () => {
  for (const value of ['risky', 'accept_all', 'catch_all']) assert.equal(normalizeReacherVerdict(value), 'catch_all');
});

test('Reacher negative and unknown verdicts are inconclusive, never invalid', () => {
  for (const value of ['invalid', 'false', 'unsafe', 'unknown', null, undefined, '']) assert.equal(normalizeReacherVerdict(value), 'unknown');
});
