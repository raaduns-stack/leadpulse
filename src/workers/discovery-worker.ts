import { createHash } from 'node:crypto';
import type { Pool } from 'pg';
import {
  buildFallbackSeeds,
  planRecordDiscovery,
  shouldPauseOnSerperStatus,
  type SeedCandidate,
  type SerperQueryRule,
  type SourceRecord,
  type SuppressionChecker,
} from '../services/gate2Discovery';

export const BUCKET_MODULUS = 1024;

export function deriveRecordBucket(sourceRecordId: string): number {
  const digest = createHash('sha256').update(sourceRecordId).digest();
  return digest.readUInt16BE(0) % BUCKET_MODULUS;
}

export interface DiscoveryBatchConfig {
  workerId: string;
  bucket: number;
  batchSize: number;
  leaseSeconds: number;
  skipSerperIfWebsiteExists: boolean;
  maxQueriesPerRecord: number;
  dailyRequestCap: number;
  serperApiKey?: string;
}

export interface DiscoveryBatchSummary {
  claimed: number;
  suppressed: number;
  directSeedsQueued: number;
  serperQueriesExecuted: number;
  pausedForQuota: boolean;
}

export async function reapExpiredLeases(pool: Pool): Promise<number> {
  const res = await pool.query(`
    UPDATE client_record_claims
    SET status = 'pending',
        lease_owner = NULL,
        lease_expires_at = NULL,
        updated_at = NOW()
    WHERE status = 'leased'
      AND lease_expires_at IS NOT NULL
      AND lease_expires_at < NOW()
  `);
  return res.rowCount ?? 0;
}

export async function upsertSeedCandidates(pool: Pool, candidates: SeedCandidate[]): Promise<number> {
  let inserted = 0;
  for (const seed of candidates) {
    const res = await pool.query(
      `
      INSERT INTO seed_urls (url, root_origin, hop_depth, source_type, source_record_id, status)
      VALUES ($1, $2, $3, $4, $5, 'pending')
      ON CONFLICT (url, hop_depth) DO NOTHING
      `,
      [seed.url, seed.rootOrigin, seed.hopDepth, seed.sourceType, seed.sourceRecordId ?? null]
    );
    inserted += res.rowCount ?? 0;
  }
  return inserted;
}

export async function runDiscoveryBatch(params: {
  pool: Pool;
  config: DiscoveryBatchConfig;
  fetchSourceRecords: (ids: string[]) => Promise<SourceRecord[]>;
  loadRules: () => Promise<SerperQueryRule[]>;
  executeSerper?: (query: string, options: Record<string, unknown>) => Promise<{ status: number; links: string[] }>;
}): Promise<DiscoveryBatchSummary> {
  const { pool, config, fetchSourceRecords, loadRules, executeSerper } = params;
  const client = await pool.connect();
  let claimedIds: string[] = [];

  try {
    await client.query('BEGIN');
    await client.query(
      `
      UPDATE client_record_claims
      SET status = 'pending',
          lease_owner = NULL,
          lease_expires_at = NULL,
          updated_at = NOW()
      WHERE status = 'leased'
        AND lease_expires_at IS NOT NULL
        AND lease_expires_at < NOW()
      `
    );

    const claimRes = await client.query<{ source_record_id: string }>(`
      WITH candidates AS (
        SELECT id
        FROM client_record_claims
        WHERE random_bucket = $1
          AND status = 'pending'
          AND (lease_expires_at IS NULL OR lease_expires_at < NOW())
        ORDER BY id ASC
        LIMIT $2
        FOR UPDATE SKIP LOCKED
      )
      UPDATE client_record_claims c
      SET status = 'leased',
          lease_owner = $3,
          lease_expires_at = NOW() + ($4 || ' seconds')::interval,
          attempt_count = c.attempt_count + 1,
          updated_at = NOW()
      FROM candidates
      WHERE c.id = candidates.id
      RETURNING c.source_record_id
    `, [config.bucket, config.batchSize, config.workerId, String(config.leaseSeconds)]);

    await client.query('COMMIT');
    claimedIds = claimRes.rows.map((r) => r.source_record_id);
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  if (claimedIds.length === 0) {
    return {
      claimed: 0,
      suppressed: 0,
      directSeedsQueued: 0,
      serperQueriesExecuted: 0,
      pausedForQuota: false,
    };
  }

  const suppression: SuppressionChecker = {
    async isSuppressed({ email, domain }) {
      const res = await pool.query<{ exists: boolean }>(
        `
        SELECT EXISTS (
          SELECT 1 FROM suppression_list
          WHERE ($1::text IS NOT NULL AND LOWER(email) = LOWER($1))
             OR ($2::text IS NOT NULL AND LOWER(domain) = LOWER($2))
        ) AS exists
        `,
        [email ?? null, domain ?? null]
      );
      return Boolean(res.rows[0]?.exists);
    },
  };

  const spendRes = await pool.query<{ requests_used: number; paused_until: string | null }>(`
    INSERT INTO discovery_spend_state (day_utc, requests_used, daily_request_cap)
    VALUES (CURRENT_DATE, 0, $1)
    ON CONFLICT (day_utc) DO UPDATE SET daily_request_cap = EXCLUDED.daily_request_cap
    RETURNING requests_used, paused_until
  `, [config.dailyRequestCap]);

  const currentUsed = spendRes.rows[0]?.requests_used ?? 0;
  const pausedUntil = spendRes.rows[0]?.paused_until ? new Date(spendRes.rows[0].paused_until) : null;
  let remainingBudget = pausedUntil && pausedUntil > new Date() ? 0 : Math.max(0, config.dailyRequestCap - currentUsed);

  const records = await fetchSourceRecords(claimedIds);
  const rules = await loadRules();

  let suppressed = 0;
  let directSeedsQueued = 0;
  let serperQueriesExecuted = 0;
  let pausedForQuota = false;

  for (const record of records) {
    const plan = await planRecordDiscovery({
      record,
      suppression,
      rules,
      skipSerperIfWebsiteExists: config.skipSerperIfWebsiteExists,
      dailyRequestsRemaining: remainingBudget,
      maxQueriesPerRecord: config.maxQueriesPerRecord,
    });

    if (plan.skippedSuppressed) {
      suppressed += 1;
      await pool.query(
        `
        UPDATE client_record_claims
        SET status = 'skipped_suppressed',
            lease_owner = NULL,
            lease_expires_at = NULL,
            consumed_at = NOW(),
            updated_at = NOW()
        WHERE source_record_id = $1
        `,
        [record.id]
      );
      continue;
    }

    if (plan.directSeed) {
      directSeedsQueued += await upsertSeedCandidates(pool, [plan.directSeed]);
    }

    for (const rendered of plan.renderedQueries) {
      if (!executeSerper || !config.serperApiKey) break;
      const result = await executeSerper(rendered.query, rendered.serperOptions);
      serperQueriesExecuted += 1;
      remainingBudget = Math.max(0, remainingBudget - 1);

      await pool.query(
        `
        UPDATE discovery_spend_state
        SET requests_used = requests_used + 1,
            updated_at = NOW()
        WHERE day_utc = CURRENT_DATE
        `
      );

      if (shouldPauseOnSerperStatus(result.status)) {
        pausedForQuota = true;
        await pool.query(
          `
          UPDATE discovery_spend_state
          SET paused_until = NOW() + INTERVAL '1 hour',
              pause_reason = $1,
              updated_at = NOW()
          WHERE day_utc = CURRENT_DATE
          `,
          [`http_${result.status}`]
        );
        break;
      }

      const fallbackSeeds = buildFallbackSeeds({ organicResultUrls: result.links });
      await upsertSeedCandidates(pool, fallbackSeeds);
    }

    await pool.query(
      `
      UPDATE client_record_claims
      SET status = 'consumed',
          lease_owner = NULL,
          lease_expires_at = NULL,
          consumed_at = NOW(),
          updated_at = NOW()
      WHERE source_record_id = $1
      `,
      [record.id]
    );

    if (pausedForQuota) break;
  }

  return {
    claimed: claimedIds.length,
    suppressed,
    directSeedsQueued,
    serperQueriesExecuted,
    pausedForQuota,
  };
}
