import type { IHttpClient } from '@crawlee/types';
import { PinnedHttpClient } from './pinnedHttpClient.ts';
import { extractEmailsFromHtml } from './emailExtraction.ts';
import type { DocumentKind } from './documentWorker.ts';

export interface CrawlSeed {
  id?: string | number;
  url: string;
  hopDepth: number;
  leaseToken?: string;
  sourceClientId?: string | number;
  campaignId?: string | number;
  keyword?: string;
  discoverySource?: 'record_queue' | 'keyword_fallback' | 'bulk_fallback';
  discoveredFrom?: string;
}

export interface SeedSource {
  claim(limit: number): Promise<CrawlSeed[]>;
  complete(seed: CrawlSeed): Promise<void>;
  fail(seed: CrawlSeed, reason: string): Promise<void>;
  discover(parent: CrawlSeed, urls: string[]): Promise<void>;
}

export interface CrawlResult {
  url: string;
  emails: ReturnType<typeof extractEmailsFromHtml>;
  sourceType: 'html' | 'pdf' | 'spreadsheet';
  sourceClientId?: string | number;
  campaignId?: string | number;
  keyword?: string;
}

const rawResponseBodies = new WeakMap<Response, Buffer>();

function documentKind(url: string, mime: string): DocumentKind | undefined {
  const path = new URL(url).pathname.toLowerCase();
  if (mime.includes('application/pdf') || path.endsWith('.pdf')) return 'pdf';
  if (mime.includes('application/vnd.ms-excel') || path.endsWith('.xls')) return 'xls';
  if (mime.includes('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') || path.endsWith('.xlsx')) return 'xlsx';
  if (mime.includes('text/csv') || mime.includes('application/csv') || path.endsWith('.csv')) return 'csv';
  return undefined;
}

function isUnsupportedAsset(pathname: string): boolean {
  return /\.(?:avif|bmp|gif|ico|jpe?g|png|svg|webp|mp[34]|mov|avi|woff2?|ttf|eot|zip|gz|rar)(?:$|[?#])/i.test(pathname);
}

function idValue(value: unknown): string | number | undefined {
  return typeof value === 'string' || typeof value === 'number' ? value : undefined;
}

export interface DaemonOptions {
  seeds: SeedSource;
  onResult?: (result: CrawlResult) => Promise<void>;
  pollMs?: number;
  maxRequestsPerMinute?: number;
  perDomainDelayMs?: number;
  httpClient?: IHttpClient;
}

export function createCrawleeDaemon(options: DaemonOptions) {
  let stopping = false;
  let started = false;
  let starting = false;
  const domainNext = new Map<string, number>();
  const domainFailures = new Map<string, number>();
  const domainBackoff = new Map<string, number>();
  const seedByKey = new Map<string, CrawlSeed>();
  const transport = options.httpClient ?? new PinnedHttpClient();
  const httpClient: IHttpClient = {
    async sendRequest(request, requestOptions) {
      const response = await transport.sendRequest(request, requestOptions);
      rawResponseBodies.set(response, Buffer.from(await response.clone().arrayBuffer()));
      return response;
    },
  };
  let crawler: import('crawlee').CheerioCrawler | undefined;
  let loop: Promise<void> | undefined;
  let crawlerRun: Promise<unknown> | undefined;

  const createCrawler = async (): Promise<import('crawlee').CheerioCrawler> => {
    const { CheerioCrawler, MemoryStorageBackend } = await import('crawlee');
    return new CheerioCrawler({
      storageBackend: new MemoryStorageBackend(),
      httpClient,
      maxConcurrency: 10,
      minConcurrency: 1,
      maxRequestsPerMinute: options.maxRequestsPerMinute ?? 120,
      maxRequestRetries: 2,
      requestHandlerTimeoutSecs: 30,
      respectRobotsTxtFile: true,
      keepAlive: true,
      additionalMimeTypes: [
        'application/pdf',
        'application/vnd.ms-excel',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'text/csv',
        'application/csv',
        'application/octet-stream',
      ],
      preNavigationHooks: [async ({ request }) => {
        const host = new URL(request.url).hostname.toLowerCase();
        const now = Date.now();
        const slot = Math.max(now, domainNext.get(host) ?? now, domainBackoff.get(host) ?? now);
        domainNext.set(host, slot + (options.perDomainDelayMs ?? 1_000));
        if (slot > now) await new Promise((resolve) => setTimeout(resolve, slot - now));
      }],
      requestHandler: async ({ request, $, body, response, contentType, enqueueLinks }) => {
        const statusCode = response?.status;
        if (typeof statusCode === 'number' && statusCode >= 400) throw new Error(`HTTP ${statusCode}`);
        const kind = documentKind(request.url, contentType?.type ?? '');
        let emails: ReturnType<typeof extractEmailsFromHtml>;
        if (kind) {
          const documentBytes = (response ? rawResponseBodies.get(response) : undefined) ?? (Buffer.isBuffer(body) ? body : undefined);
          if (!documentBytes) throw new Error('Binary document response body unavailable');
          const { extractDocument } = await import('./documentWorker.ts');
          const parsed = await extractDocument(kind, documentBytes);
          emails = extractEmailsFromHtml(parsed.rows.map((row) => row.join(' ')).join('\n'));
        } else {
          emails = extractEmailsFromHtml($.html());
        }

        const hopDepth = Number(request.userData.hopDepth ?? 0);
        const sourceClientId = idValue(request.userData.sourceClientId);
        const campaignId = idValue(request.userData.campaignId);
        const keyword = typeof request.userData.keyword === 'string' ? request.userData.keyword : undefined;
        const discoverySource = request.userData.discoverySource === 'keyword_fallback' || request.userData.discoverySource === 'bulk_fallback'
          ? request.userData.discoverySource
          : 'record_queue';
        const seedKey = String(request.userData.seedKey ?? '');
        const seed = seedByKey.get(seedKey);
        const host = new URL(request.url).hostname.toLowerCase();
        domainFailures.delete(host);
        domainBackoff.delete(host);

        await options.onResult?.({
          url: request.url,
          emails,
          sourceType: kind === 'pdf' ? 'pdf' : kind ? 'spreadsheet' : 'html',
          sourceClientId,
          campaignId,
          keyword,
        });

        if (!kind && hopDepth < 2) {
          const externalLinks = new Set<string>();
          $('a[href]').each((_index, element) => {
            const href = $(element).attr('href');
            if (!href) return;
            try {
              const target = new URL(href, request.url);
              if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password) return;
              if (target.hostname.toLowerCase() === host || isUnsupportedAsset(target.pathname)) return;
              target.hash = '';
              externalLinks.add(target.toString());
            } catch {
              // Invalid links are ignored; the seed URL remains the durable work item.
            }
          });
          if (externalLinks.size) {
            await options.seeds.discover({
              url: request.url,
              hopDepth,
              sourceClientId,
              campaignId,
              keyword,
              discoverySource,
            }, [...externalLinks]);
          }
          await enqueueLinks({
            strategy: 'same-domain',
            transformRequestFunction: (requestOptions) => {
              const target = new URL(requestOptions.url);
              if (isUnsupportedAsset(target.pathname)) return null;
              requestOptions.userData = {
                ...request.userData,
                ...requestOptions.userData,
                hopDepth: hopDepth + 1,
                isSeed: false,
              };
              return requestOptions;
            },
          });
        }

        if (seed && request.userData.isSeed === true) {
          await options.seeds.complete(seed);
          seedByKey.delete(seedKey);
        }
      },
      failedRequestHandler: async ({ request }) => {
        const host = new URL(request.url).hostname.toLowerCase();
        const failures = Math.min(8, (domainFailures.get(host) ?? 0) + 1);
        domainFailures.set(host, failures);
        domainBackoff.set(host, Date.now() + Math.min(300_000, 1_000 * (2 ** failures)));
        const seedKey = String(request.userData.seedKey ?? '');
        const seed = seedByKey.get(seedKey);
        if (seed && request.userData.isSeed === true) {
          await options.seeds.fail(seed, 'crawl_failed');
          seedByKey.delete(seedKey);
        }
      },
    });
  };

  const runLoop = async () => {
    const activeCrawler = crawler;
    if (!activeCrawler) throw new Error('Crawler is not initialized');
    crawlerRun = activeCrawler.run();
    void crawlerRun.catch(() => undefined);
    while (!stopping) {
      let seeds: CrawlSeed[];
      try {
        seeds = await options.seeds.claim(10);
      } catch (error) {
        console.error('CrawlForge seed claim failed; retrying:', error instanceof Error ? error.message : 'unknown error');
        if (!stopping) await new Promise((resolve) => setTimeout(resolve, options.pollMs ?? 10_000));
        continue;
      }
      seeds.sort((a, b) => a.hopDepth - b.hopDepth);
      for (const seed of seeds) {
        if (stopping) break;
        try {
          const key = `${String(seed.id ?? seed.url)}:${seed.leaseToken ?? 'unfenced'}`;
          seedByKey.set(key, seed);
          await activeCrawler.addRequests([{
            url: seed.url,
            userData: {
              hopDepth: seed.hopDepth,
              seedKey: key,
              isSeed: true,
              sourceClientId: seed.sourceClientId,
              campaignId: seed.campaignId,
              keyword: seed.keyword,
              discoverySource: seed.discoverySource,
            },
          }]);
        } catch (error) {
          seedByKey.delete(`${String(seed.id ?? seed.url)}:${seed.leaseToken ?? 'unfenced'}`);
          await options.seeds.fail(seed, error instanceof Error ? error.name : 'enqueue_failed');
        }
      }
      if (!stopping) await new Promise((resolve) => setTimeout(resolve, options.pollMs ?? 10_000));
    }
  };

  return {
    async start() {
      if (process.env.CRAWLFORGE_ENABLED !== 'true') throw new Error('CrawlForge is disabled; set CRAWLFORGE_ENABLED=true explicitly');
      if (started || starting) throw new Error('CrawlForge daemon already started');
      starting = true;
      stopping = false;
      try {
        crawler = await createCrawler();
        started = true;
        loop = runLoop();
        return loop;
      } finally {
        starting = false;
      }
    },
    async stop() {
      if (started) {
        stopping = true;
        await loop;
        crawler?.stop('CrawlForge shutdown requested');
        await crawlerRun;
        started = false;
      }
      await crawler?.teardown();
      crawler = undefined;
    },
  };
}
