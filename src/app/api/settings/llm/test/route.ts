import { NextRequest, NextResponse } from 'next/server';
import { authenticateRequest } from '../../../../../auth';
import { createDatabasePool } from '../../../../../db';
import { isSameOriginRequest } from '../../../../../csrf';
import { decryptSecret } from '../../../../../security';
import { testLlmConnection } from '../../../../../llmProvider';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: { 'Cache-Control': 'no-store' } });
  const pool = createDatabasePool();
  try {
    const user = await authenticateRequest(pool, request.headers.get('cookie'));
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
    if (user.role !== 'admin') return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: { 'Cache-Control': 'no-store' } });
    const result = await pool.query('SELECT llm_base_url, llm_model_id, llm_api_key_enc FROM system_settings WHERE id = 1');
    const settings = result.rows[0];
    if (!settings?.llm_base_url || !settings.llm_model_id) return NextResponse.json({ error: 'Save an endpoint and model ID first' }, { status: 400 });
    const apiKey = settings.llm_api_key_enc ? decryptSecret(settings.llm_api_key_enc) : null;
    await testLlmConnection(settings.llm_base_url, settings.llm_model_id, apiKey);
    return NextResponse.json({ success: true, message: 'LLM endpoint and model responded successfully.' }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'LLM connectivity test failed. Verify HTTPS endpoint, model ID, API key and provider compatibility.' }, { status: 502, headers: { 'Cache-Control': 'no-store' } });
  } finally {
    await pool.end();
  }
}
