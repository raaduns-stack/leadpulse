export interface SourceRecord {
  id: string;
  email?: string | null;
  website?: string | null;
  company?: string | null;
  firstname?: string | null;
  lastname?: string | null;
  title?: string | null;
  industry?: string | null;
  city?: string | null;
  company_city?: string | null;
  country?: string | null;
}

export interface SerperQueryRule {
  id: number;
  name: string;
  priority: number;
  enabled: boolean;
  template: string;
  whenConditions?: Record<string, unknown>;
  stopOnMatch: boolean;
  maxQueriesPerRecord: number;
  seedHopDepth: number;
  serperOptions?: {
    gl?: string;
    hl?: string;
    num?: number;
    tbs?: string;
  };
  domainAllowlist?: string[];
  domainBlocklist?: string[];
}

export interface SeedCandidate {
  url: string;
  rootOrigin: string;
  hopDepth: number;
  sourceType: 'direct_website' | 'serper_rule' | 'keyword_fallback' | 'bulk_url';
  sourceRecordId?: string;
}

export interface RenderedQuery {
  ruleName: string;
  query: string;
  seedHopDepth: number;
  serperOptions: Record<string, unknown>;
  domainAllowlist: string[];
  domainBlocklist: string[];
  warnings: string[];
}

export interface DryRunSampleResult {
  recordId: string;
  skippedSuppressed: boolean;
  directSeed: SeedCandidate | null;
  renderedQueries: RenderedQuery[];
  warnings: string[];
}

export interface SuppressionChecker {
  isSuppressed(input: { email?: string | null; domain?: string | null }): Promise<boolean>;
}

const TOKEN_REGEX = /\{\{([a-zA-Z0-9_]+)\}\}/g;

export function normalizeRootOrigin(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return `${parsed.protocol}//${parsed.hostname.toLowerCase()}`;
  } catch {
    return null;
  }
}

export function extractDomain(emailOrUrl: string | null | undefined): string | null {
  if (!emailOrUrl) return null;
  const trimmed = emailOrUrl.trim().toLowerCase();
  if (trimmed.includes('@')) {
    const parts = trimmed.split('@');
    return parts[1] || null;
  }
  const origin = normalizeRootOrigin(trimmed);
  if (!origin) return null;
  return new URL(origin).hostname.toLowerCase();
}

export function renderQueryRule(rule: SerperQueryRule, record: SourceRecord): RenderedQuery | null {
  const warnings: string[] = [];
  const tokenMap: Record<string, string> = {
    company: (record.company ?? '').trim(),
    firstname: (record.firstname ?? '').trim(),
    lastname: (record.lastname ?? '').trim(),
    title: (record.title ?? '').trim(),
    industry: (record.industry ?? '').trim(),
    city: (record.city ?? '').trim(),
    company_city: (record.company_city ?? '').trim(),
    country: (record.country ?? '').trim(),
    website: (record.website ?? '').trim(),
  };

  let missingToken = false;
  const rendered = rule.template
    .replace(TOKEN_REGEX, (_, key: string) => {
      const value = tokenMap[key];
      if (!value) {
        missingToken = true;
        warnings.push(`missing_token:${key}`);
        return '';
      }
      return value;
    })
    .replace(/\(\s*(?:OR\s+)*\)/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (!rendered || missingToken) {
    return null;
  }

  return {
    ruleName: rule.name,
    query: rendered,
    seedHopDepth: rule.seedHopDepth,
    serperOptions: rule.serperOptions ?? { gl: 'za', hl: 'en', num: 10 },
    domainAllowlist: rule.domainAllowlist ?? [],
    domainBlocklist: rule.domainBlocklist ?? [],
    warnings,
  };
}

export async function planRecordDiscovery(params: {
  record: SourceRecord;
  suppression: SuppressionChecker;
  rules: SerperQueryRule[];
  skipSerperIfWebsiteExists: boolean;
  dailyRequestsRemaining: number;
  maxQueriesPerRecord: number;
}): Promise<DryRunSampleResult> {
  const { record, suppression, rules, skipSerperIfWebsiteExists, dailyRequestsRemaining, maxQueriesPerRecord } = params;
  const warnings: string[] = [];
  const rootOrigin = normalizeRootOrigin(record.website);
  const emailDomain = extractDomain(record.email);
  const websiteDomain = rootOrigin ? extractDomain(rootOrigin) : null;

  const suppressed = await suppression.isSuppressed({
    email: record.email,
    domain: emailDomain ?? websiteDomain,
  });

  if (suppressed) {
    return {
      recordId: record.id,
      skippedSuppressed: true,
      directSeed: null,
      renderedQueries: [],
      warnings: ['suppressed_pre_seed'],
    };
  }

  const directSeed: SeedCandidate | null = rootOrigin
    ? {
        url: rootOrigin,
        rootOrigin,
        hopDepth: 0,
        sourceType: 'direct_website',
        sourceRecordId: record.id,
      }
    : null;

  if (directSeed && skipSerperIfWebsiteExists) {
    return {
      recordId: record.id,
      skippedSuppressed: false,
      directSeed,
      renderedQueries: [],
      warnings,
    };
  }

  const sortedRules = [...rules]
    .filter((r) => r.enabled)
    .sort((a, b) => a.priority - b.priority);

  const renderedQueries: RenderedQuery[] = [];
  let budgetLeft = Math.min(maxQueriesPerRecord, Math.max(0, dailyRequestsRemaining));

  for (const rule of sortedRules) {
    if (budgetLeft <= 0) {
      warnings.push('query_budget_exhausted');
      break;
    }
    const rendered = renderQueryRule(rule, record);
    if (!rendered) {
      warnings.push(`rule_skipped_empty:${rule.name}`);
      continue;
    }
    const take = Math.min(rule.maxQueriesPerRecord, budgetLeft);
    for (let i = 0; i < take; i += 1) {
      renderedQueries.push(rendered);
      budgetLeft -= 1;
    }
    if (rule.stopOnMatch) {
      break;
    }
  }

  return {
    recordId: record.id,
    skippedSuppressed: false,
    directSeed,
    renderedQueries,
    warnings,
  };
}

export function buildFallbackSeeds(params: {
  keywords?: string[];
  bulkUrls?: string[];
  organicResultUrls?: string[];
}): SeedCandidate[] {
  const seeds: SeedCandidate[] = [];
  const seen = new Set<string>();

  const pushSeed = (candidate: SeedCandidate) => {
    const key = `${candidate.hopDepth}:${candidate.url}`;
    if (!seen.has(key)) {
      seen.add(key);
      seeds.push(candidate);
    }
  };

  for (const rawUrl of params.bulkUrls ?? []) {
    const rootOrigin = normalizeRootOrigin(rawUrl);
    if (!rootOrigin) continue;
    const trimmed = rawUrl.trim();
    pushSeed({ url: trimmed, rootOrigin, hopDepth: 0, sourceType: 'bulk_url' });
    pushSeed({ url: rootOrigin, rootOrigin, hopDepth: 0, sourceType: 'bulk_url' });
  }

  for (const rawUrl of params.organicResultUrls ?? []) {
    const rootOrigin = normalizeRootOrigin(rawUrl);
    if (!rootOrigin) continue;
    const trimmed = rawUrl.trim();
    pushSeed({ url: trimmed, rootOrigin, hopDepth: 0, sourceType: 'keyword_fallback' });
    pushSeed({ url: rootOrigin, rootOrigin, hopDepth: 0, sourceType: 'keyword_fallback' });
  }

  for (const kw of params.keywords ?? []) {
    const clean = kw.trim();
    if (!clean) continue;
    const syntheticKey = `keyword:${clean.toLowerCase()}`;
    if (!seen.has(syntheticKey)) {
      seen.add(syntheticKey);
    }
  }

  return seeds;
}

export function shouldPauseOnSerperStatus(statusCode: number): boolean {
  return statusCode === 429 || statusCode === 402 || statusCode === 403;
}
