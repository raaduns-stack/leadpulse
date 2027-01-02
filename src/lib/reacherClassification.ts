export type ReacherVerdict = 'valid' | 'catch_all' | 'unknown';

/**
 * Reacher is best-effort. Negative mailbox verdicts are inconclusive because
 * hosted providers may suppress recipient enumeration; only downstream
 * delivery/bounce feedback is authoritative for real-world deliverability.
 */
export function normalizeReacherVerdict(value: unknown): ReacherVerdict {
  const result = String(value ?? '').toLowerCase();
  if (result === 'safe' || result === 'valid' || result === 'true') return 'valid';
  if (result === 'risky' || result === 'accept_all' || result === 'catch_all') return 'catch_all';
  return 'unknown';
}
