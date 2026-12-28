import test from 'node:test';
import assert from 'node:assert/strict';
import { validateLlmSettingsInput, toPublicLlmSettings } from '../../src/llmSettings.ts';

test('accepts provider-neutral HTTPS endpoint settings', () => {
  assert.deepEqual(validateLlmSettingsInput({
    enabled: true,
    baseUrl: 'https://llm.example/v1',
    modelId: 'model-custom',
    apiKey: 'secret-value',
  }), {
    enabled: true,
    baseUrl: 'https://llm.example/v1',
    modelId: 'model-custom',
    apiKey: 'secret-value',
  });
});

test('allows disabled configuration without selecting a vendor or model', () => {
  assert.deepEqual(validateLlmSettingsInput({ enabled: false, baseUrl: null, modelId: null }), {
    enabled: false, baseUrl: null, modelId: null,
  });
});

test('rejects malformed, insecure, credential-bearing and fragmented URLs', () => {
  for (const baseUrl of ['not-a-url', 'http://llm.example/v1', 'ftp://llm.example', 'https://user:pass@llm.example/v1', 'https://llm.example/v1#secret']) {
    assert.throws(() => validateLlmSettingsInput({ enabled: true, baseUrl, modelId: 'm' }));
  }
});

test('rejects invalid model identifiers and oversized keys', () => {
  assert.throws(() => validateLlmSettingsInput({ enabled: true, baseUrl: null, modelId: ' model ' }));
  assert.throws(() => validateLlmSettingsInput({ enabled: true, baseUrl: null, modelId: 'm', apiKey: 'x'.repeat(4097) }));
});

test('public settings never return encrypted credential material', () => {
  assert.deepEqual(toPublicLlmSettings({
    llm_enabled: true,
    llm_base_url: 'https://llm.example/v1',
    llm_model_id: 'm',
    llm_api_key_enc: 'encrypted-value',
  }), { enabled: true, baseUrl: 'https://llm.example/v1', modelId: 'm', hasApiKey: true });
});
