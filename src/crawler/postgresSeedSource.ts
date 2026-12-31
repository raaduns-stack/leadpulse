import type { Pool } from 'pg';
import type { CrawlSeed, SeedSource } from './crawleeDaemon.ts';

export interface PostgresCrawlSeed extends CrawlSeed {
  leaseToken: string;
}

export function createPostgresSeedSource(pool: Pool, options: { leaseSeconds?: number; batchSize?: number } = {}): SeedSource {
  const leaseSeconds = Math.max(30, Math.min(3600, options.leaseSeconds ?? 300));
  const batchSize = Math.max(1, Math.min(50, options.batchSize ?? 10));

  return {
    async claim(limit) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(`
          UPDATE seed_urls
             SET status = CASE WHEN retry_count + 1 >= max_retries THEN 'dead_letter' ELSE 'pending' END,
                 retry_count = retry_count + 1,
                 queued_at = CASE WHEN retry_count + 1 >= max_retries THEN NULL
                   ELSE NOW() + make_interval(secs => LEAST(3600, 15 * power(2, LEAST(retry_count, 8)))::int) END,
                 lease_expires_at = NULL,
                 last_error = 'lease_expired'
           WHERE status = 'queued' AND lease_expires_at <= NOW()
        `);
        const result = await client.query(`
          WITH picked AS (
            SELECT id FROM seed_urls
             WHERE status = 'pending' AND (queued_at IS NULL OR queued_at <= NOW())
             ORDER BY hop_depth ASC, id ASC
             FOR UPDATE SKIP LOCKED
             LIMIT $1
          )
          UPDATE seed_urls AS seed
             SET status = 'queued', queued_at = clock_timestamp(),
                 lease_expires_at = clock_timestamp() + make_interval(secs => $2)
            FROM picked
           WHERE seed.id = picked.id
          RETURNING seed.id, seed.url, seed.hop_depth, seed.source_client_id, seed.campaign_id,
                    seed.keyword, seed.discovery_source, seed.discovered_from,
                    seed.queued_at::text AS lease_token
        `, [Math.min(batchSize, Math.max(1, limit)), leaseSeconds]);
        await client.query('COMMIT');
        return result.rows.map(row => ({
          id: String(row.id),
          url: String(row.url),
          hopDepth: Number(row.hop_depth),
          leaseToken: String(row.lease_token),
          ...(row.source_client_id == null ? {} : { sourceClientId: String(row.source_client_id) }),
          ...(row.campaign_id == null ? {} : { campaignId: String(row.campaign_id) }),
          ...(row.keyword == null ? {} : { keyword: String(row.keyword) }),
          discoverySource: row.discovery_source === 'keyword_fallback' || row.discovery_source === 'bulk_fallback' ? row.discovery_source : 'record_queue',
          ...(row.discovered_from == null ? {} : { discoveredFrom: String(row.discovered_from) }),
        })) as PostgresCrawlSeed[];
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },

    async discover(parent, urls) {
      const hopDepth = parent.hopDepth + 1;
      if (hopDepth > 2) return;
      const discoverySource = parent.discoverySource ?? 'record_queue';
      const inserted = new Set<string>();
      for (const raw of urls) {
        let target: URL;
        try {
          target = new URL(raw);
        } catch {
          continue;
        }
        if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password) continue;
        target.hash = '';
        const normalizedUrl = target.toString();
        if (inserted.has(normalizedUrl)) continue;
        inserted.add(normalizedUrl);
        await pool.query(`
          INSERT INTO seed_urls
            (url, domain, source_client_id, campaign_id, discovery_source, keyword,
             hop_depth, discovered_from, status)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending')
          ON CONFLICT (url, hop_depth) DO NOTHING
        `, [normalizedUrl, target.hostname.toLowerCase(), parent.sourceClientId ?? null,
          parent.campaignId ?? null, discoverySource, parent.keyword ?? null, hopDepth, parent.url]);
      }
    },

    async complete(seed) {
      await pool.query(`
        UPDATE seed_urls SET status = 'done', completed_at = NOW(),
          lease_expires_at = NULL, last_error = NULL
        WHERE id = $1 AND status = 'queued'
          AND queued_at = $2::timestamptz AND lease_expires_at > clock_timestamp()
      `, [seed.id, seed.leaseToken]);
    },

    async fail(seed, reason) {
      await pool.query(`
        UPDATE seed_urls
           SET retry_count = retry_count + 1,
               status = CASE WHEN retry_count + 1 >= max_retries THEN 'dead_letter' ELSE 'pending' END,
               queued_at = CASE WHEN retry_count + 1 >= max_retries THEN NULL
                 ELSE NOW() + make_interval(secs => LEAST(3600, 15 * power(2, LEAST(retry_count, 8)))::int) END,
               lease_expires_at = NULL,
               last_error = LEFT($2, 300)
         WHERE id = $1 AND status = 'queued'
           AND queued_at = $3::timestamptz AND lease_expires_at > clock_timestamp()
      `, [seed.id, reason.slice(0, 300), seed.leaseToken]);
    },
  };
}
