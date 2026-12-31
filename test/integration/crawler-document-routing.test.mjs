import test from 'node:test';
import assert from 'node:assert/strict';
import xlsx from 'xlsx';
import { ResponseWithUrl } from '@crawlee/http-client';
import { createCrawleeDaemon } from '../../src/crawler/crawleeDaemon.ts';
import { closeDocumentWorkers } from '../../src/crawler/documentWorker.ts';

function minimalPdf() {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << >> /Contents 4 0 R >>','<< /Length 0 >>\nstream\n\nendstream'];
  let body = '%PDF-1.4\n'; const offsets = [0];
  for (let i = 0; i < objects.length; i++) { offsets.push(Buffer.byteLength(body)); body += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`; }
  const xref = Buffer.byteLength(body); body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) body += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  return Buffer.from(body + `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
}

test('crawler routes real PDF, XLS, XLSX and CSV response bodies through document workers', async () => {
  const book = xlsx.utils.book_new();
  xlsx.utils.book_append_sheet(book, xlsx.utils.aoa_to_sheet([['name', 'email'], ['Ada', 'ada@example.com']]), 'Contacts');
  const files = new Map([
    ['/contacts.pdf', { mime: 'application/pdf', bytes: minimalPdf() }],
    ['/contacts.xls', { mime: 'application/vnd.ms-excel', bytes: xlsx.write(book, { type: 'buffer', bookType: 'xls' }) }],
    ['/contacts.xlsx', { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', bytes: xlsx.write(book, { type: 'buffer', bookType: 'xlsx' }) }],
    ['/contacts.csv', { mime: 'text/csv', bytes: Buffer.from('name,email\nAda,ada@example.com\n') }],
  ]);
  const completed = [];
  const failures = [];
  const results = [];
  const source = {
    claim: async () => completed.length < files.size ? [...files.keys()].slice(completed.length).map((path, i) => ({ id: completed.length + i + 1, url: `https://fixtures.invalid${path}`, hopDepth: 0 })) : [],
    complete: async seed => { completed.push(seed.url); },
    fail: async (seed, reason) => { failures.push({ url: seed.url, reason }); },
  };
  const httpClient = {
    async sendRequest(request) {
      const url = new URL(request.url);
      const file = files.get(url.pathname);
      if (!file) return new ResponseWithUrl('', { status: 404, url: request.url });
      return new ResponseWithUrl(file.bytes, { status: 200, headers: { 'content-type': file.mime }, url: request.url });
    },
  };
  const prior = process.env.CRAWLFORGE_ENABLED;
  process.env.CRAWLFORGE_ENABLED = 'true';
  const daemon = createCrawleeDaemon({ seeds: source, httpClient, pollMs: 20, perDomainDelayMs: 0, onResult: async result => results.push(result) });
  let running;
  try {
    running = daemon.start();
    const deadline = Date.now() + 10_000;
    while (completed.length < files.size && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(completed.length, 4, `completed ${completed.length} of 4 document seeds; failures=${JSON.stringify(failures)}`);
    assert.deepEqual(results.map(result => result.sourceType).sort(), ['pdf', 'spreadsheet', 'spreadsheet', 'spreadsheet']);
    for (const result of results.filter(item => item.sourceType !== 'pdf')) assert.equal(result.emails[0]?.email, 'ada@example.com');
  } finally {
    await daemon.stop();
    if (running) await running;
    if (prior === undefined) delete process.env.CRAWLFORGE_ENABLED; else process.env.CRAWLFORGE_ENABLED = prior;
    await closeDocumentWorkers();
  }
});
