import test from 'node:test';
import assert from 'node:assert/strict';
import { WorkerPool } from '../../src/crawler/workerPool.ts';

const workerUrl = new URL('./fixtures/worker-pool-fixture.mjs', import.meta.url);

test('worker pool returns task results and remains reusable after task errors', async () => {
  const pool = new WorkerPool({ workerUrl, size: 1, maxQueueSize: 2, taskTimeoutMs: 3000 });
  try {
    assert.equal(await pool.run({ value: 'ok' }), 'ok');
    await assert.rejects(pool.run({ mode: 'throw' }), /fixture failure/);
    assert.equal(await pool.run({ value: 'still alive' }), 'still alive');
  } finally {
    await pool.close();
  }
});

test('worker pool enforces the bounded waiting queue', async () => {
  const pool = new WorkerPool({ workerUrl, size: 1, maxQueueSize: 1, taskTimeoutMs: 3000 });
  try {
    const first = pool.run({ value: 'first', delayMs: 80 });
    await new Promise((resolve) => setTimeout(resolve, 10));
    const second = pool.run({ value: 'second' });
    await assert.rejects(pool.run({ value: 'overflow' }), /queue is full/);
    assert.equal(await first, 'first');
    assert.equal(await second, 'second');
  } finally {
    await pool.close();
  }
});

test('worker pool replaces a worker after a task timeout', async () => {
  const pool = new WorkerPool({ workerUrl, size: 1, maxQueueSize: 1, taskTimeoutMs: 3000 });
  try {
    await assert.rejects(pool.run({ value: 'late', delayMs: 600 }, { timeoutMs: 250 }), /timed out/);
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(await pool.run({ value: 'replacement' }), 'replacement');
  } finally {
    await pool.close();
  }
});

test('worker pool supports cancellation and deterministic shutdown', async () => {
  const pool = new WorkerPool({ workerUrl, size: 1, maxQueueSize: 1, taskTimeoutMs: 3000 });
  const controller = new AbortController();
  try {
    const pending = pool.run({ value: 'cancelled', delayMs: 100 }, { signal: controller.signal });
    await new Promise((resolve) => setTimeout(resolve, 10));
    controller.abort();
    await assert.rejects(pending, /aborted/);
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(await pool.run({ value: 'after cancellation' }), 'after cancellation');
    await pool.drainAndClose();
    await assert.rejects(pool.run({ value: 'closed' }), /closed/);
  } finally {
    await pool.close();
  }
});

test('worker pool transfers ArrayBuffer ownership and recovers from worker crash', async () => {
  const pool = new WorkerPool({ workerUrl, size: 1, maxQueueSize: 1, taskTimeoutMs: 3000 });
  try {
    const data = new ArrayBuffer(32);
    assert.equal(await pool.run({ data }, { transferList: [data] }), 32);
    assert.equal(data.byteLength, 0, 'transferred buffer must be detached in the caller');
    await assert.rejects(pool.run({ mode: 'crash' }), /exited unexpectedly|thread failed/);
    await new Promise(resolve => setTimeout(resolve, 50));
    assert.equal(await pool.run({ value: 'recovered' }), 'recovered');
  } finally { await pool.close(); }
});
