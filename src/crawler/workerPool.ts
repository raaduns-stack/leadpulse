import { Worker } from 'node:worker_threads';
import type { TransferListItem } from 'node:worker_threads';

export interface WorkerPoolOptions {
  workerUrl: URL;
  size: number;
  maxQueueSize: number;
  taskTimeoutMs: number;
}

export interface WorkerTaskOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  transferList?: TransferListItem[];
}

type WorkerReply<T> = { id: number; ok: true; result: T } | { id: number; ok: false; error: string };

interface Task<TInput, TOutput> {
  id: number;
  payload: TInput;
  resolve: (value: TOutput) => void;
  reject: (reason: Error) => void;
  signal?: AbortSignal;
  timeoutMs: number;
  transferList?: TransferListItem[];
  abort?: () => void;
  timer?: ReturnType<typeof setTimeout>;
}

interface Slot<TInput, TOutput> {
  worker: Worker;
  current?: Task<TInput, TOutput>;
  retiring: boolean;
}

/**
 * Fixed-size worker_threads pool with a bounded waiting queue.
 * Worker messages must use { id, payload } and reply with
 * { id, ok: true, result } or { id, ok: false, error }.
 */
export class WorkerPool<TInput, TOutput> {
  private readonly options: WorkerPoolOptions;
  private readonly slots = new Set<Slot<TInput, TOutput>>();
  private readonly queue: Task<TInput, TOutput>[] = [];
  private readonly idleWaiters: Array<() => void> = [];
  private nextId = 1;
  private closed = false;

  constructor(options: WorkerPoolOptions) {
    this.options = options;
    if (!Number.isInteger(options.size) || options.size < 1 || options.size > 4) {
      throw new Error('Worker pool size must be between 1 and 4');
    }
    if (!Number.isInteger(options.maxQueueSize) || options.maxQueueSize < 0) {
      throw new Error('Worker pool queue size must be a non-negative integer');
    }
    if (!Number.isInteger(options.taskTimeoutMs) || options.taskTimeoutMs < 1) {
      throw new Error('Worker task timeout must be a positive integer');
    }
    for (let i = 0; i < options.size; i += 1) this.spawn();
  }

  run(payload: TInput, options: WorkerTaskOptions = {}): Promise<TOutput> {
    if (this.closed) return Promise.reject(new Error('Worker pool is closed'));
    if (options.signal?.aborted) return Promise.reject(new Error('Worker task aborted'));
    if (this.queue.length >= this.options.maxQueueSize && !this.hasIdleSlot()) {
      return Promise.reject(new Error('Worker pool queue is full'));
    }

    return new Promise<TOutput>((resolve, reject) => {
      const task: Task<TInput, TOutput> = {
        id: this.nextId++,
        payload,
        resolve,
        reject,
        signal: options.signal,
        timeoutMs: options.timeoutMs ?? this.options.taskTimeoutMs,
        transferList: options.transferList,
      };
      if (options.signal) {
        task.abort = () => {
          const queuedIndex = this.queue.indexOf(task);
          if (queuedIndex >= 0) {
            this.queue.splice(queuedIndex, 1);
            this.rejectTask(task, new Error('Worker task aborted'));
            this.notifyIdle();
            return;
          }
          const slot = [...this.slots].find((candidate) => candidate.current === task);
          if (slot) this.failSlot(slot, new Error('Worker task aborted'));
        };
        options.signal.addEventListener('abort', task.abort, { once: true });
      }
      if (!Number.isInteger(task.timeoutMs) || task.timeoutMs < 1) {
        this.rejectTask(task, new Error('Worker task timeout must be a positive integer'));
        return;
      }
      this.queue.push(task);
      this.pump();
    });
  }

  async drainAndClose(): Promise<void> {
    if (this.closed) return;
    if (this.queue.length > 0 || [...this.slots].some((slot) => slot.current)) {
      await new Promise<void>((resolve) => this.idleWaiters.push(resolve));
    }
    await this.close();
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    for (const task of this.queue.splice(0)) this.rejectTask(task, new Error('Worker pool closed'));
    const workers = [...this.slots];
    for (const slot of workers) {
      if (slot.current) this.rejectTask(slot.current, new Error('Worker pool closed'));
      slot.current = undefined;
      slot.retiring = true;
    }
    await Promise.all(workers.map((slot) => slot.worker.terminate().catch(() => 0)));
    this.slots.clear();
    this.notifyIdle();
  }

  private hasIdleSlot(): boolean {
    return [...this.slots].some((slot) => !slot.current && !slot.retiring);
  }

  private spawn(): void {
    if (this.closed) return;
    const slot: Slot<TInput, TOutput> = {
      worker: new Worker(this.options.workerUrl),
      retiring: false,
    };
    this.slots.add(slot);
    slot.worker.on('message', (reply: WorkerReply<TOutput>) => {
      if (slot.retiring || !slot.current || reply?.id !== slot.current.id) return;
      const task = slot.current;
      slot.current = undefined;
      this.clearTask(task);
      if (reply.ok) task.resolve(reply.result);
      else task.reject(new Error(reply.error || 'Worker task failed'));
      this.pump();
      this.notifyIdle();
    });
    slot.worker.on('error', (error) => this.failSlot(slot, new Error('Worker thread failed', { cause: error })));
    slot.worker.on('exit', (code) => {
      if (!slot.retiring && !this.closed) {
        this.failSlot(slot, new Error(`Worker thread exited unexpectedly (code ${code})`));
      }
    });
    this.pump();
  }

  private pump(): void {
    if (this.closed) return;
    for (const slot of this.slots) {
      if (slot.retiring || slot.current) continue;
      let task = this.queue.shift();
      while (task && task.signal?.aborted) {
        this.rejectTask(task, new Error('Worker task aborted'));
        task = this.queue.shift();
      }
      if (!task) break;
      slot.current = task;
      task.timer = setTimeout(() => this.failSlot(slot, new Error('Worker task timed out')), task.timeoutMs);
      try {
        slot.worker.postMessage({ id: task.id, payload: task.payload }, task.transferList ?? []);
      } catch (error) {
        this.failSlot(slot, new Error('Unable to dispatch worker task', { cause: error }));
      }
    }
    this.notifyIdle();
  }

  private failSlot(slot: Slot<TInput, TOutput>, error: Error): void {
    if (slot.retiring) return;
    slot.retiring = true;
    if (slot.current) {
      this.rejectTask(slot.current, error);
      slot.current = undefined;
    }
    this.slots.delete(slot);
    void slot.worker.terminate().catch(() => 0).finally(() => {
      if (!this.closed) this.spawn();
      this.pump();
      this.notifyIdle();
    });
  }

  private clearTask(task: Task<TInput, TOutput>): void {
    if (task.timer) clearTimeout(task.timer);
    if (task.signal && task.abort) task.signal.removeEventListener('abort', task.abort);
  }

  private rejectTask(task: Task<TInput, TOutput>, error: Error): void {
    this.clearTask(task);
    task.reject(error);
  }

  private notifyIdle(): void {
    if (this.queue.length || [...this.slots].some((slot) => slot.current)) return;
    for (const resolve of this.idleWaiters.splice(0)) resolve();
  }
}
