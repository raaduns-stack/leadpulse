import type { Pool } from 'pg';
import { decryptSecret } from './security.ts';
import { recordBucket } from './discovery/buckets.ts';
import { resolveSourceDestination } from './sourceDestination.ts';
import { sourceTlsOptions } from './sourceTlsOptions.ts';

type Engine = 'mysql' | 'postgres';
type Connector = {
  source_db_engine: Engine;
  source_db_host: string;
  source_db_port: number;
  source_db_name: string;
  source_db_schema: string | null;
  source_db_table: string;
  source_db_user: string;
  source_db_pass_enc: string;
  source_db_ssl: boolean;
  source_field_mapping: Record<string, string> | string;
};

export type IndexResult = { imported: number; duplicates: number; nextCursor: string | null; complete: boolean };
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_$]{0,127}$/;
const MAX_BATCH = 5000;
const MAX_RECORD_RETRIES = 5;

function quoteIdentifier(value: string, engine: Engine): string {
  if (!IDENTIFIER.test(value)) throw new Error('Source identifier is invalid');
  return engine === 'mysql' ? `\`${value}\`` : `"${value}"`;
}

function parseMapping(value: Connector['source_field_mapping']): { id: string } {
  let mapping: unknown = value;
  if (typeof value === 'string') {
    try { mapping = JSON.parse(value) as unknown; } catch { throw new Error('Source field mapping is invalid JSON'); }
  }
  if (!mapping || typeof mapping !== 'object' || Array.isArray(mapping)) throw new Error('Source field mapping is invalid');
  const idColumn = (mapping as Record<string, unknown>).id;
  if (typeof idColumn !== 'string' || !IDENTIFIER.test(idColumn)) throw new Error('Map the source primary-key column to the LeadPulse id field before indexing');
  return { id: idColumn };
}

function validateCursor(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  const cursor = String(value);
  if (!/^[1-9][0-9]*$/.test(cursor) || BigInt(cursor) > 9223372036854775807n) throw new Error('cursor must be a positive BIGINT source ID');
  return cursor;
}

/** Bounded keyset import of source IDs only; source transaction is explicitly read-only. */
export async function indexSourceRecordIds(appPool: Pool, cursorInput: unknown, requestedLimit: unknown): Promise<IndexResult> {
  const cursor = validateCursor(cursorInput);
  const limit = Number(requestedLimit ?? 1000);
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_BATCH) throw new Error(`limit must be an integer between 1 and ${MAX_BATCH}`);

  const settings = await appPool.query<Connector>(
    `SELECT source_db_engine, source_db_host, source_db_port, source_db_name,
            source_db_schema, source_db_table, source_db_user, source_db_pass_enc,
            source_db_ssl, source_field_mapping FROM system_settings WHERE id = 1`,
  );
  if (settings.rowCount !== 1) throw new Error('Source connector settings are not initialized');
  const config = settings.rows[0];
  if (!config.source_db_host || !config.source_db_name || !config.source_db_user || !config.source_db_pass_enc) throw new Error('Configure and test the source connector before indexing');
  const { id: idName } = parseMapping(config.source_field_mapping);
  const password = decryptSecret(config.source_db_pass_enc);
  const destination = await resolveSourceDestination(config.source_db_host);
  const table = config.source_db_engine === 'mysql'
    ? quoteIdentifier(config.source_db_table, 'mysql')
    : [config.source_db_schema, config.source_db_table].filter(Boolean).map(value => quoteIdentifier(value!, 'postgres')).join('.');
  const idColumn = quoteIdentifier(idName, config.source_db_engine);
  let ids: string[] = [];

  if (config.source_db_engine === 'mysql') {
    const mysql = await import('mysql2/promise');
    const connection = await mysql.createConnection({
      host: destination.address, port: config.source_db_port, database: config.source_db_name,
      user: config.source_db_user, password, ssl: sourceTlsOptions(destination, config.source_db_ssl) || undefined,
      connectTimeout: 5000, multipleStatements: false, supportBigNumbers: true, bigNumberStrings: true,
    });
    try {
      await connection.query('START TRANSACTION READ ONLY');
      const sql = `SELECT ${idColumn} AS source_id FROM ${table} ${cursor ? `WHERE ${idColumn} > ?` : ''} ORDER BY ${idColumn} ASC LIMIT ?`;
      const [rows] = await connection.execute(sql, cursor ? [cursor, limit + 1] : [limit + 1]);
      ids = (rows as Array<{ source_id: string | number | bigint }>).map(row => String(row.source_id));
      await connection.rollback();
    } catch (error) {
      await connection.rollback().catch(() => undefined);
      throw error;
    } finally { await connection.end(); }
  } else {
    const { Client } = await import('pg');
    const client = new Client({
      host: destination.address, port: config.source_db_port, database: config.source_db_name,
      user: config.source_db_user, password, ssl: sourceTlsOptions(destination, config.source_db_ssl),
      connectionTimeoutMillis: 5000, statement_timeout: 10000,
    });
    await client.connect();
    try {
      await client.query('BEGIN READ ONLY');
      const sql = `SELECT ${idColumn} AS source_id FROM ${table} ${cursor ? `WHERE ${idColumn} > $1` : ''} ORDER BY ${idColumn} ASC LIMIT ${cursor ? '$2' : '$1'}`;
      const result = await client.query(sql, cursor ? [cursor, limit + 1] : [limit + 1]);
      ids = result.rows.map((row: { source_id: string | number | bigint }) => String(row.source_id));
      await client.query('ROLLBACK');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally { await client.end(); }
  }

  const hasMore = ids.length > limit;
  const page = ids.slice(0, limit);
  for (const id of page) {
    if (!/^[1-9][0-9]*$/.test(id) || BigInt(id) > 9223372036854775807n) throw new Error('Source primary key must contain positive BIGINT values');
  }

  let imported = 0;
  if (page.length) {
    const values: unknown[] = [];
    const tuples = page.map((id, index) => {
      values.push(id, recordBucket(id));
      return `($${index * 2 + 1}::bigint, $${index * 2 + 2}::smallint)`;
    });
    const result = await appPool.query(
      `INSERT INTO client_record_claims (client_record_id, random_bucket)
       VALUES ${tuples.join(', ')} ON CONFLICT (client_record_id) DO NOTHING
       RETURNING client_record_id`,
      values,
    );
    imported = result.rowCount ?? 0;
  }
  return { imported, duplicates: page.length - imported, nextCursor: page.length ? page[page.length - 1] : cursor, complete: !hasMore };
}

export type ClaimedRecord = { clientRecordId: string; leaseExpiresAt: string };

/** Concurrent-safe local claims using PostgreSQL row locks and SKIP LOCKED. */
export async function claimDiscoveryRecords(appPool: Pool, workerId: string, requestedLimit = 25, leaseSeconds = 300): Promise<ClaimedRecord[]> {
  if (!/^[A-Za-z0-9._:-]{1,100}$/.test(workerId)) throw new Error('workerId is invalid');
  if (!Number.isInteger(requestedLimit) || requestedLimit < 1 || requestedLimit > 500) throw new Error('limit must be between 1 and 500');
  if (!Number.isInteger(leaseSeconds) || leaseSeconds < 30 || leaseSeconds > 3600) throw new Error('leaseSeconds must be between 30 and 3600');
  const result = await appPool.query(
    `WITH picked AS (
       SELECT client_record_id FROM client_record_claims
        WHERE status = 'unclaimed'
        ORDER BY random_bucket, client_record_id
        LIMIT $1 FOR UPDATE SKIP LOCKED
     )
     UPDATE client_record_claims AS claims
        SET status = 'leased', leased_by = $2,
            lease_expires_at = NOW() + ($3::integer * INTERVAL '1 second'), updated_at = NOW()
       FROM picked WHERE claims.client_record_id = picked.client_record_id
     RETURNING claims.client_record_id::text AS client_record_id,
               claims.lease_expires_at::text AS lease_expires_at`,
    [requestedLimit, workerId, leaseSeconds],
  );
  return result.rows.map(row => ({ clientRecordId: row.client_record_id, leaseExpiresAt: row.lease_expires_at }));
}

/** Requeue expired leases without losing or consuming the record. */
export async function reapExpiredDiscoveryLeases(appPool: Pool, limit = 500): Promise<number> {
  if (!Number.isInteger(limit) || limit < 1 || limit > 5000) throw new Error('limit must be between 1 and 5000');
  const result = await appPool.query(
    `WITH expired AS (
       SELECT client_record_id FROM client_record_claims
        WHERE status = 'leased' AND lease_expires_at <= NOW()
        ORDER BY lease_expires_at, client_record_id
        LIMIT $1 FOR UPDATE SKIP LOCKED
     )
     UPDATE client_record_claims AS claims
        SET status = CASE WHEN retry_count + 1 >= ${MAX_RECORD_RETRIES} THEN 'failed' ELSE 'unclaimed' END,
            leased_by = NULL, lease_expires_at = NULL,
            retry_count = retry_count + 1, updated_at = NOW()
       FROM expired WHERE claims.client_record_id = expired.client_record_id
     RETURNING claims.client_record_id`,
    [limit],
  );
  return result.rowCount ?? 0;
}
