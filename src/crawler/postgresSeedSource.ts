import type { Pool } from 'pg';
import type { CrawlSeed, SeedSource } from './crawleeDaemon.ts';

export interface PostgresCrawlSeed extends CrawlSeed {
  sourceClientId?: string | number;
  campaignId?: string | number;
  keyword?: string;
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
          WITH picked AS MATERIALIZED (
            SELECT id, domain,
                   CASE WHEN url ~ '^https?://[^/?#]+/?([?#].*)?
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
          ...(row.discovery_source == null ? {} : { discoverySource: row.discovery_source }),
          ...(row.discovered_from == null ? {} : { discoveredFrom: String(row.discovered_from) }),
        })) as PostgresCrawlSeed[];
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      } finally {
        client.release();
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

    async discover(parent, urls) {
      const unique = new Map<string, { url: string; domain: string }>();
      for (const value of urls) {
        try {
          const target = new URL(value);
          if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password) continue;
          // External discoveries become independent domain-root seeds. The current
          // crawl never fetches them; the scheduler claims each root separately.
          target.hostname = target.hostname.toLowerCase().replace(/^www\./, '');
          target.pathname = '/';
          target.search = '';
          target.hash = '';
          const url = target.toString();
          unique.set(target.hostname, { url, domain: target.hostname });
        } catch {
          // Invalid discovered URLs are ignored.
        }
      }
      const entries = [...unique.values()];
      if (!entries.length) return;
      const params: unknown[] = [];
      const tuples = entries.map((entry, index) => {
        const offset = index * 8;
        params.push(entry.url, entry.domain, parent.sourceClientId ?? null, parent.campaignId ?? null,
          'crawl_external', parent.keyword ?? null, parent.hopDepth + 1, parent.url);
        return `($${offset + 1},$${offset + 2},$${offset + 3},$${offset + 4},$${offset + 5},$${offset + 6},$${offset + 7},$${offset + 8})`;
      });
      await pool.query(`
        INSERT INTO seed_urls (url, domain, source_client_id, campaign_id, discovery_source, keyword, hop_depth, discovered_from)
        VALUES ${tuples.join(',')}
        ON CONFLICT DO NOTHING
      `, params);
    },
  };
}
 THEN 0 ELSE 1 END AS base_priority,
                   hop_depth
              FROM seed_urls
             WHERE status = 'pending' AND (queued_at IS NULL OR queued_at <= NOW())
             ORDER BY domain ASC, base_priority ASC, hop_depth ASC, id ASC
             FOR UPDATE SKIP LOCKED
             LIMIT $1
          ), updated AS (
            UPDATE seed_urls AS seed
               SET status = 'queued', queued_at = clock_timestamp(),
                   lease_expires_at = clock_timestamp() + make_interval(secs => $2)
              FROM picked
             WHERE seed.id = picked.id
            RETURNING seed.id, seed.url, seed.hop_depth, seed.source_client_id, seed.campaign_id, seed.keyword,
                      seed.discovery_source, seed.discovered_from, seed.queued_at::text AS lease_token
          )
          SELECT updated.*
            FROM updated
            JOIN picked ON picked.id = updated.id
           ORDER BY picked.domain ASC, picked.base_priority ASC, picked.hop_depth ASC, picked.id ASC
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
          ...(row.discovery_source == null ? {} : { discoverySource: row.discovery_source }),
          ...(row.discovered_from == null ? {} : { discoveredFrom: String(row.discovered_from) }),
        })) as PostgresCrawlSeed[];
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      } finally {
        client.release();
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

    async discover(parent, urls) {
      const unique = new Map<string, { url: string; domain: string }>();
      for (const value of urls) {
        try {
          const target = new URL(value);
          if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password) continue;
          // External discoveries become independent domain-root seeds. The current
          // crawl never fetches them; the scheduler claims each root separately.
          target.hostname = target.hostname.toLowerCase().replace(/^www\./, '');
          target.pathname = '/';
          target.search = '';
          target.hash = '';
          const url = target.toString();
          unique.set(target.hostname, { url, domain: target.hostname });
        } catch {
          // Invalid discovered URLs are ignored.
        }
      }
      const entries = [...unique.values()];
      if (!entries.length) return;
      const params: unknown[] = [];
      const tuples = entries.map((entry, index) => {
        const offset = index * 8;
        params.push(entry.url, entry.domain, parent.sourceClientId ?? null, parent.campaignId ?? null,
          'crawl_external', parent.keyword ?? null, parent.hopDepth + 1, parent.url);
        return `($${offset + 1},$${offset + 2},$${offset + 3},$${offset + 4},$${offset + 5},$${offset + 6},$${offset + 7},$${offset + 8})`;
      });
      await pool.query(`
        INSERT INTO seed_urls (url, domain, source_client_id, campaign_id, discovery_source, keyword, hop_depth, discovered_from)
        VALUES ${tuples.join(',')}
        ON CONFLICT DO NOTHING
      `, params);
    },
  };
}
