import type { PoolClient } from 'pg';

/** Reclaim crashed enrichment leases with bounded retries and exponential backoff. */
export async function reapExpiredLeadLeases(client: PoolClient, limit = 500): Promise<number> {
  if (!Number.isInteger(limit) || limit < 1 || limit > 5000) throw new Error('limit must be between 1 and 5000');
  const result = await client.query(`WITH expired AS (
    SELECT id FROM extracted_emails WHERE status='processing' AND lease_expires_at <= NOW()
    ORDER BY lease_expires_at,id FOR UPDATE SKIP LOCKED LIMIT $1
  ) UPDATE extracted_emails e SET
    status=CASE WHEN e.retry_count+1 >= e.max_retries THEN 'dead_letter' ELSE 'pending' END,
    retry_count=e.retry_count+1,
    available_at=CASE WHEN e.retry_count+1 >= e.max_retries THEN NULL
      ELSE NOW()+make_interval(secs => LEAST(3600,15*power(2,LEAST(e.retry_count,8)))::int) END,
    locked_at=NULL,lease_expires_at=NULL,error_message='Recovered expired Gate 4 lease',updated_at=NOW()
  FROM expired WHERE e.id=expired.id RETURNING e.id`, [limit]);
  return result.rowCount ?? 0;
}
