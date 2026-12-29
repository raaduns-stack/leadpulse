import { parentPort } from 'node:worker_threads';

if (!parentPort) throw new Error('Worker parent port is unavailable');

parentPort.on('message', ({ id, payload }) => {
  const delay = Number(payload?.delayMs ?? 0);
  setTimeout(() => {
    if (payload?.mode === 'throw') {
      parentPort.postMessage({ id, ok: false, error: 'fixture failure' });
      return;
    }
    parentPort.postMessage({ id, ok: true, result: payload?.value ?? null });
  }, delay);
});
