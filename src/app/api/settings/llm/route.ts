import { NextRequest, NextResponse } from 'next/server';
import { authenticateRequest } from '../../../../auth';
import { createDatabasePool } from '../../../../db';
import { isSameOriginRequest } from '../../../../csrf';
import { encryptSecret } from '../../../../security';
import { toPublicLlmSettings, validateLlmSettingsInput } from '../../../../llmSettings';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function forbidden() {
  return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: { 'Cache-Control': 'no-store' } });
}

async function adminStatus(request: NextRequest, pool: ReturnType<typeof createDatabasePool>) {
  const user = await authenticateRequest(pool, request.headers.get('cookie'));
  return !user ? 401 : user.role === 'admin' ? 0 : 403;
}

export async function GET(request: NextRequest) {
  const pool = createDatabasePool();
  try {
    const status = await adminStatus(request, pool);
    if (status) return NextResponse.json({ error: status === 401 ? 'Unauthorized' : 'Forbidden' }, { status, headers: { 'Cache-Control': 'no-store' } });
    const result = await pool.query(
      'SELECT llm_enabled, llm_base_url, llm_model_id, llm_api_key_enc FROM system_settings WHERE id = 1',
    );
    if (result.rowCount !== 1) return NextResponse.json({ error: 'Settings are not initialized' }, { status: 503 });
    return NextResponse.json(toPublicLlmSettings(result.rows[0]), { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Unable to load settings' }, { status: 500, headers: { 'Cache-Control': 'no-store' } });
  } finally {
    await pool.end();
  }
}

export async function PUT(request: NextRequest) {
  if (!isSameOriginRequest(request)) return forbidden();
  const pool = createDatabasePool();
  try {
    const status = await adminStatus(request, pool);
    if (status) return NextResponse.json({ error: status === 401 ? 'Unauthorized' : 'Forbidden' }, { status, headers: { 'Cache-Control': 'no-store' } });
    let input;
    try { input = validateLlmSettingsInput(await request.json()); }
    catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : 'Invalid settings' }, { status: 400 });
    }

    const encryptedKey = input.apiKey ? encryptSecret(input.apiKey) : null;
    const result = await pool.query(
      `UPDATE system_settings
          SET llm_enabled = $1,
              llm_base_url = $2,
              llm_model_id = $3,
              llm_api_key_enc = CASE
                WHEN $4::boolean THEN NULL
                WHEN $5::text IS NOT NULL THEN $5
                ELSE llm_api_key_enc
              END,
              updated_at = NOW()
        WHERE id = 1
        RETURNING llm_enabled, llm_base_url, llm_model_id, llm_api_key_enc`,
      [input.enabled, input.baseUrl, input.modelId, input.clearApiKey === true, encryptedKey],
    );
    if (result.rowCount !== 1) return NextResponse.json({ error: 'Settings are not initialized' }, { status: 503 });
    return NextResponse.json(toPublicLlmSettings(result.rows[0]), { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Unable to save settings' }, { status: 500, headers: { 'Cache-Control': 'no-store' } });
  } finally {
    await pool.end();
  }
}
