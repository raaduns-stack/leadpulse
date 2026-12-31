import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { WorkerPool } from './workerPool.ts';
export type DocumentKind = 'pdf' | 'xls' | 'xlsx' | 'csv';
export interface DocumentResult { rows: string[][]; pages?: number }
const MAX_BYTES = 15 * 1024 * 1024;
const size = Math.max(1, availableParallelism() - 1);
const pool = new WorkerPool<{ kind: DocumentKind; data: ArrayBuffer }, DocumentResult>({ workerUrl: pathToFileURL(join(process.cwd(), 'src/crawler/workers/documentWorkerEntry.mjs')), size, maxQueueSize: 8, taskTimeoutMs: 30_000 });
export async function extractDocument(kind: DocumentKind, input: Uint8Array, timeoutMs = 30_000): Promise<DocumentResult> {
  if (input.byteLength > MAX_BYTES) throw new Error('Document exceeds 15 MiB limit');
  const data = Uint8Array.from(input).buffer;
  return pool.run({ kind, data }, { timeoutMs, transferList: [data] });
}
export async function closeDocumentWorkers(): Promise<void> { await pool.drainAndClose(); }
