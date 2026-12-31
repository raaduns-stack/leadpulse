import { Pool } from 'pg';
import { createCrawleeDaemon } from './crawleeDaemon.ts';
import { createPostgresSeedSource } from './postgresSeedSource.ts';

const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 10, connectionTimeoutMillis: 30000, idleTimeoutMillis: 30000, keepAlive: true, application_name: 'leadpulse-crawleforge' });
let daemon: ReturnType<typeof createCrawleeDaemon> | undefined;
let stopping = false;

async function run() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
  while (!stopping) {
    try {
    const result = await pool.query('SELECT discovery_enabled, discovery_lease_seconds, discovery_claim_batch_size FROM system_settings WHERE id=1');
    const settings = result.rows[0];
    if (settings?.discovery_enabled === true) {
      if (!daemon) {
        daemon = createCrawleeDaemon({
          seeds: createPostgresSeedSource(pool, { leaseSeconds: Number(settings.discovery_lease_seconds) || 300, batchSize: Number(settings.discovery_claim_batch_size) || 10 }),
          onResult: async ({ url, emails, sourceType, sourceClientId, campaignId, keyword }) => {
            for (const email of emails) {
              const emailDomain = email.email.slice(email.email.lastIndexOf('@') + 1).toLowerCase();
              await pool.query(`
                INSERT INTO extracted_emails (email, domain, source_client_id, campaign_id, keyword, source_url, source_type)
                VALUES ($1, $2, $3, $4, $5, $6, $7)
                ON CONFLICT (email) DO UPDATE SET
                  domain = EXCLUDED.domain, source_url = EXCLUDED.source_url,
                  source_type = EXCLUDED.source_type, updated_at = NOW()
                WHERE extracted_emails.status = 'pending' AND extracted_emails.synced_at IS NULL
              `, [email.email, emailDomain, sourceClientId ?? null, campaignId ?? null, keyword ?? null, url, sourceType ?? 'html']);
            }
          },
        });
        process.env.CRAWLFORGE_ENABLED = 'true';
        void daemon.start().catch(error => { console.error('CrawlForge daemon stopped:', error instanceof Error ? error.message : 'unknown error'); process.exit(1); });
        console.log('CrawlForge enabled by discovery settings');
      }
    } else if (daemon) {
      await daemon.stop();
      daemon = undefined;
      console.log('CrawlForge paused by discovery settings');
    }
    } catch (error) {
      console.error('CrawlForge control-loop database error; retrying:', error instanceof Error ? error.message : 'unknown error');
    }
    if (!stopping) await new Promise(resolve => setTimeout(resolve, 10_000));
  }
}

async function shutdown() {
  if (stopping) return;
  stopping = true;
  await daemon?.stop().catch(() => undefined);
  await pool.end();
}
process.once('SIGINT', () => { void shutdown(); });
process.once('SIGTERM', () => { void shutdown(); });
run().catch(async error => {
  console.error('CrawlForge startup failed:', error instanceof Error ? error.message : 'unknown error');
  await pool.end();
  process.exitCode = 1;
});
