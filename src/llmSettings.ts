export interface LlmSettingsInput {
  enabled: boolean;
  baseUrl: string | null;
  modelId: string | null;
  apiKey?: string;
  clearApiKey?: boolean;
}

export interface PublicLlmSettings {
  enabled: boolean;
  baseUrl: string | null;
  modelId: string | null;
  hasApiKey: boolean;
}

export function validateLlmSettingsInput(value: unknown): LlmSettingsInput {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Settings payload must be an object');
  }
  const input = value as Record<string, unknown>;
  if (typeof input.enabled !== 'boolean') throw new Error('enabled must be a boolean');

  const baseUrl = input.baseUrl === '' || input.baseUrl === null ? null : input.baseUrl;
  if (baseUrl !== null && typeof baseUrl !== 'string') throw new Error('baseUrl must be a string or null');
  if (typeof baseUrl === 'string') {
    if (baseUrl.length > 2048) throw new Error('baseUrl is too long');
    let parsed: URL;
    try { parsed = new URL(baseUrl); } catch { throw new Error('baseUrl must be a valid absolute URL'); }
    if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.hash) {
      throw new Error('baseUrl must use HTTP(S) and must not contain credentials or a fragment');
    }
  }

  const modelId = input.modelId === '' || input.modelId === null ? null : input.modelId;
  if (modelId !== null && (typeof modelId !== 'string' || modelId.length > 200 || modelId.trim() !== modelId)) {
    throw new Error('modelId must be a trimmed string of at most 200 characters');
  }
  const apiKey = input.apiKey === undefined ? undefined : input.apiKey;
  if (apiKey !== undefined && (typeof apiKey !== 'string' || apiKey.length > 4096)) {
    throw new Error('apiKey must be a string of at most 4096 characters');
  }
  if (input.clearApiKey !== undefined && typeof input.clearApiKey !== 'boolean') {
    throw new Error('clearApiKey must be a boolean');
  }
  if (input.clearApiKey === true && typeof apiKey === 'string' && apiKey.length > 0) {
    throw new Error('Do not provide apiKey and clearApiKey together');
  }

  return {
    enabled: input.enabled,
    baseUrl: baseUrl as string | null,
    modelId: modelId as string | null,
    ...(apiKey === undefined ? {} : { apiKey: apiKey as string }),
    ...(input.clearApiKey === true ? { clearApiKey: true } : {}),
  };
}

export function toPublicLlmSettings(row: {
  llm_enabled: boolean;
  llm_base_url: string | null;
  llm_model_id: string | null;
  llm_api_key_enc: string | null;
}): PublicLlmSettings {
  return {
    enabled: row.llm_enabled,
    baseUrl: row.llm_base_url,
    modelId: row.llm_model_id,
    hasApiKey: Boolean(row.llm_api_key_enc),
  };
}
