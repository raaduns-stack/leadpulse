import type { ResolvedSourceDestination } from './sourceDestination.ts';

/** Shared TLS policy for the admin connection test and indexer. */
export function sourceTlsOptions(destination: ResolvedSourceDestination, enabled: boolean) {
  return enabled
    ? { rejectUnauthorized: true as const, ...(destination.servername ? { servername: destination.servername } : {}) }
    : false;
}
