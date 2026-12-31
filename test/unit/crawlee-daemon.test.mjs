import test from 'node:test';
import assert from 'node:assert/strict';
import { createCrawleeDaemon } from '../../src/crawler/crawleeDaemon.ts';
test('CrawlForge daemon remains dormant unless explicitly enabled', async () => { const prior = process.env.CRAWLFORGE_ENABLED; delete process.env.CRAWLFORGE_ENABLED; const daemon = createCrawleeDaemon({ seeds: { claim: async () => [], complete: async () => {}, fail: async () => {}, discover: async () => {} } }); try { await assert.rejects(daemon.start(), /disabled/); } finally { await daemon.stop(); if (prior !== undefined) process.env.CRAWLFORGE_ENABLED = prior; } });
