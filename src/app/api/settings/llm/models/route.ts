import { NextRequest, NextResponse } from 'next/server';
import { authenticateRequest } from '../../../../../auth';
import { createDatabasePool } from '../../../../../db';
import { decryptSecret } from '../../../../../security';
import { discoverLlmModels } from '../../../../../llmProvider';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const pool = createDatabasePool();
  try {
    const user = await authenticateRequest(pool, request.headers.get('cookie'));
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
    if (user.role !== 'admin') return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: { 'Cache-Control': 'no-store' } });
    const result = await pool.query('SELECT llm_base_url, llm_api_key_enc FROM system_settings WHERE id = 1');
    if (result.rowCount !== 1 || !result.rows[0].llm_base_url) return NextResponse.json({ error: 'Configure and save an LLM base URL first' }, { status: 400 });
    const apiKey = result.rows[0].llm_api_key_enc ? decryptSecret(result.rows[0].llm_api_key_enc) : null;
    const models = await discoverLlmModels(result.rows[0].llm_base_url, apiKey);
    return NextResponse.json({ models }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Unable to discover models. Verify HTTPS endpoint, API key and provider /models support.' }, { status: 502, headers: { 'Cache-Control': 'no-store' } });
  } finally {
    await pool.end();
  }
}
