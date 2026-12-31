import { parentPort } from 'node:worker_threads';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import xlsx from 'xlsx';
import { parse } from 'csv-parse/sync';
if (!parentPort) throw new Error('Worker parent port unavailable');
const MAX_ROWS = 100_000, MAX_CELLS = 1_000_000, MAX_OUTPUT_BYTES = 8 * 1024 * 1024;
function boundRows(rows) {
  const out = []; let cells = 0, bytes = 0;
  for (const row of rows) {
    if (out.length >= MAX_ROWS) throw new Error('Document row limit exceeded');
    const next = row.slice(0, 256).map(v => String(v ?? '').slice(0, 4096));
    cells += next.length; bytes += next.reduce((n, v) => n + Buffer.byteLength(v), 0);
    if (cells > MAX_CELLS || bytes > MAX_OUTPUT_BYTES) throw new Error('Document extraction output limit exceeded');
    out.push(next);
  }
  return out;
}
parentPort.on('message', async ({ id, payload }) => {
  try {
    const bytes = new Uint8Array(payload.data); let rows = []; let pages;
    if (payload.kind === 'csv') rows = boundRows(parse(bytes, { bom: true, skip_empty_lines: true, relax_column_count: true, to: MAX_ROWS + 1 }).map(row => row.map(v => String(v))));
    else if (payload.kind === 'xls' || payload.kind === 'xlsx') {
      const book = xlsx.read(bytes, { type: 'array', cellText: true, cellDates: false, sheetRows: MAX_ROWS + 1 });
      const all = [];
      for (const name of book.SheetNames || []) {
        const sheetRows = xlsx.utils.sheet_to_json(book.Sheets[name], { header: 1, raw: false, blankrows: false });
        for (const row of sheetRows) { all.push(row); if (all.length > MAX_ROWS) throw new Error('Document row limit exceeded'); }
      }
      rows = boundRows(all);
    } else if (payload.kind === 'pdf') {
      const loadingTask = pdfjs.getDocument({ data: bytes, isEvalSupported: false });
      const doc = await loadingTask.promise;
      try {
        if (doc.numPages > 500) throw new Error('PDF page limit exceeded');
        pages = doc.numPages;
        for (let n = 1; n <= pages; n++) {
          const page = await doc.getPage(n); const content = await page.getTextContent();
          rows.push(content.items.map(item => 'str' in item ? String(item.str).slice(0, 4096) : '').filter(Boolean));
        }
        rows = boundRows(rows);
      } finally { await loadingTask.destroy(); }
    } else throw new Error('Unsupported document kind');
    parentPort.postMessage({ id, ok: true, result: { rows, pages } });
  } catch (error) { parentPort.postMessage({ id, ok: false, error: String(error?.message || 'Document parsing failed').slice(0, 300) }); }
});
