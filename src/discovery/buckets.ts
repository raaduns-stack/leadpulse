import { createHash } from 'node:crypto';

/**
 * Stable bucket assignment for source record IDs.
 * The source table is never modified; this value is persisted only in LeadPulse's
 * client_record_claims ledger. The same ID always maps to the same bucket.
 */
export function recordBucket(sourceId: string | number | bigint, bucketCount = 1024): number {
  if (!Number.isInteger(bucketCount) || bucketCount < 1 || bucketCount > 32768) {
    throw new Error('bucketCount must be an integer between 1 and 32768');
  }
  const id = String(sourceId).trim();
  if (!/^[1-9][0-9]*$/.test(id)) throw new Error('sourceId must be a positive integer');
  const digest = createHash('sha256').update(id, 'utf8').digest();
  return digest.readUInt32BE(0) % bucketCount;
}
