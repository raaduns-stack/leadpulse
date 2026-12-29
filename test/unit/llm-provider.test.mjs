import test from 'node:test';
import assert from 'node:assert/strict';
import { discoverLlmModels, testLlmConnection } from '../../src/llmProvider.ts';

test('rejects non-HTTPS endpoints before making a request', async () => {
  await assert.rejects(() => discoverLlmModels('http://127.0.0.1:1234/v1', null), /HTTPS/);
  await assert.rejects(() => testLlmConnection('http://localhost/v1', 'model', null), /HTTPS/);
});
