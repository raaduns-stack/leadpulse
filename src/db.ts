import { Pool } from 'pg';

/** Create a pool from the process environment. Never provide production credentials in CI. */
export function createDatabasePool(connectionString = process.env.DATABASE_URL) {
  if (!connectionString) throw new Error('DATABASE_URL is required');
  return new Pool({ connectionString, max: 5, connectionTimeoutMillis: 5_000 });
}
