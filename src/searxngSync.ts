import { mkdir, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { Pool } from 'pg';
import { decryptSecret } from './security.ts';

const execFileAsync = promisify(execFile);
const SETTINGS_PATH = process.env.SEARCHNG_SETTINGS_PATH ?? '/opt/leadpulse/searxng/settings.yml';
const COMPOSE_PATH = process.env.LEADPULSE_ENRICHMENT_COMPOSE_FILE ?? '/opt/leadpulse/current/services/docker-compose.enrichment.yml';

function yamlString(value: string): string { return JSON.stringify(value); }

export async function syncSearxngConfig(pool: Pool): Promise<{ written: boolean; restarted: boolean }> {
  const result = await pool.query(`SELECT proxy_urls_enc,enrichment_searxng_engines,enrichment_retry_limit,
    enrichment_timeout_seconds FROM system_settings WHERE id=1`);
  if (!result.rows[0]) throw new Error('Enrichment settings are not initialized');
  const row = result.rows[0] as { proxy_urls_enc: string | null; enrichment_searxng_engines: string[]; enrichment_retry_limit: number; enrichment_timeout_seconds: number };
  const proxyUrls = row.proxy_urls_enc ? JSON.parse(decryptSecret(row.proxy_urls_enc)) as string[] : [];
  const proxies = proxyUrls.length
    ? ['  proxies:', '    all://:', ...proxyUrls.map(url => `      - ${yamlString(url)}`)]
    : [];
  const content = [
    'use_default_settings: true',
    'server:',
    `  secret_key: ${yamlString(process.env.SEARXNG_SECRET_KEY ?? (() => { throw new Error('SEARXNG_SECRET_KEY is required'); })())}`,
    // SearXNG is bound to loopback and consumed only by the private enrichment sidecar.
    // Its limiter requires a Valkey service, which is intentionally not part of this stack.
    '  limiter: false',
    '  image_proxy: false',
    'search:',
    '  safe_search: 1',
    '  autocomplete: ""',
    '  formats: [html, json]',
    'outgoing:',
    `  request_timeout: ${Number(row.enrichment_timeout_seconds)}.0`,
    `  retries: ${Number(row.enrichment_retry_limit)}`,
    ...proxies,
    '',
  ].join('\n');
  await mkdir(dirname(SETTINGS_PATH), { recursive: true, mode: 0o750 });
  const temp = `${SETTINGS_PATH}.${process.pid}.tmp`;
  await writeFile(temp, content, { mode: 0o640 });
  await rename(temp, SETTINGS_PATH);
  // The settings file is atomically replaced above. A plain Compose up/restart keeps the
  // old bind-mounted inode; force-recreate remounts the new file so JSON search stays enabled.
  await execFileAsync('docker', ['compose','--progress','quiet','-f',COMPOSE_PATH,'up','-d','--quiet-pull','--force-recreate','--no-deps','searxng'], { timeout: 300000, maxBuffer: 1024*1024 });
  return { written: true, restarted: true };
}
