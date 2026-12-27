/**
 * Transaction Queue — Issue #79
 *
 * Async job queue for processing blockchain transactions (deposits, withdrawals,
 * claims).  Implements the Bull/BullMQ pattern with:
 *   - Exponential backoff retry (up to MAX_ATTEMPTS)
 *   - Dead-letter queue (DLQ) for exhausted jobs
 *   - Per-job status tracking
 *   - Webhook callbacks on completion/failure
 */

import { v4 as uuidv4 } from "uuid";
import { getCorrelationId } from "./logger.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type TxType = "deposit" | "withdrawal" | "claim";
export type JobStatus = "waiting" | "active" | "completed" | "failed" | "dead";

export interface TxJobData {
  type: TxType;
  walletAddress: string;
  amount: string;
  webhookUrl?: string;
  meta?: Record<string, unknown>;
}

export interface TxJob {
  id: string;
  data: TxJobData;
  status: JobStatus;
  attempts: number;
  createdAt: number;
  updatedAt: number;
  result?: string;
  error?: string;
}

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

const MAX_ATTEMPTS = 3;
const BASE_DELAY_MS = 1_000;
const TICK_INTERVAL_MS = 500;
const DEFAULT_SHUTDOWN_TIMEOUT_MS = 10_000;

export interface StopWorkerResult {
  drained: boolean;
  unfinishedJobIds: string[];
}

// ---------------------------------------------------------------------------
// In-memory stores
// ---------------------------------------------------------------------------

const jobs = new Map<string, TxJob>();
const waitingQueue: string[] = [];
export const deadLetterQueue: string[] = [];

// Scheduled retries: jobId -> earliest time it can be re-queued
const retrySchedule = new Map<string, number>();

// Lifetime counters (persist across completed-job pruning; reset by resetQueue)
let lifetimeEnqueued = 0;
let lifetimeCompleted = 0;
let lifetimeFailed = 0;
let lifetimeDead = 0;
let lifetimePruned = 0;

// ---------------------------------------------------------------------------
// Processor
// ---------------------------------------------------------------------------

type Processor = (job: TxJob) => Promise<string>;

let processor: Processor = async () => {
  throw new Error("No processor registered — call setProcessor() first");
};

export function setProcessor(fn: Processor): void {
  processor = fn;
}

// ---------------------------------------------------------------------------
// Webhook helper
// ---------------------------------------------------------------------------

async function fireWebhook(url: string, payload: unknown): Promise<void> {
  try {
    await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(5_000),
    });
  } catch {
    // best-effort
  }
}

// ---------------------------------------------------------------------------
// Core queue operations
// ---------------------------------------------------------------------------

export function enqueue(data: TxJobData): TxJob {
  const correlationId = getCorrelationId();
  const job: TxJob = {
    id: uuidv4(),
    data: correlationId
      ? { ...data, meta: { ...data.meta, correlationId } }
      : data,
    status: "waiting",
    attempts: 0,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  jobs.set(job.id, job);
  waitingQueue.push(job.id);
  lifetimeEnqueued += 1;
  return job;
}

/**
 * Looks up a retained job by ID.
 * Completed jobs that have been pruned after retention expiry return `undefined`.
 */
export function getJob(id: string): TxJob | undefined {
  return jobs.get(id);
}

export function listJobs(status?: string): TxJob[] {
  const all = Array.from(jobs.values());
  return status ? all.filter((j) => j.status === status) : all;
}

export function getDeadLetterJobs(): TxJob[] {
  return deadLetterQueue.map((id) => jobs.get(id)!).filter(Boolean);
}

function update(job: TxJob, patch: Partial<TxJob>): void {
  Object.assign(job, patch, { updatedAt: Date.now() });
}

function retryDelayMs(attempt: number): number {
  return BASE_DELAY_MS * Math.pow(2, attempt - 1);
}

// ---------------------------------------------------------------------------
// Single tick — processes one job from the waiting queue
// ---------------------------------------------------------------------------

export async function tick(): Promise<void> {
  if (shuttingDown) return;

  let resolveTick!: () => void;
  const tickPromise = new Promise<void>((resolve) => {
    resolveTick = resolve;
  });
  inFlightTicks.add(tickPromise);

  try {
    // Promote jobs whose retry delay has elapsed back into the waiting queue
    const now = Date.now();
    for (const [id, readyAt] of retrySchedule) {
      if (now >= readyAt) {
        retrySchedule.delete(id);
        waitingQueue.push(id);
      }
    }

    if (waitingQueue.length === 0) return;

    const id = waitingQueue.shift()!;
    const job = jobs.get(id);
    if (!job || job.status === "completed" || job.status === "dead") return;

    update(job, { status: "active" });
    job.attempts += 1;
    activeJobIds.add(job.id);

    try {
      const result = await processor(job);
      update(job, { status: "completed", result });
      if (job.data.webhookUrl) {
        await fireWebhook(job.data.webhookUrl, { jobId: job.id, status: "completed", result });
      }
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      if (job.attempts < MAX_ATTEMPTS) {
        update(job, { status: "waiting", error });
        // Schedule retry with back-off
        retrySchedule.set(job.id, Date.now() + retryDelayMs(job.attempts));
      } else {
        update(job, { status: "dead", error });
        deadLetterQueue.push(job.id);
        if (job.data.webhookUrl) {
          await fireWebhook(job.data.webhookUrl, { jobId: job.id, status: "dead", error });
        }
      }
    } finally {
      activeJobIds.delete(job.id);
    }
  } finally {
    inFlightTicks.delete(tickPromise);
    resolveTick();
  }

  pruneCompletedJobs();
}

// ---------------------------------------------------------------------------
// Worker loop (production use)
// ---------------------------------------------------------------------------

let tickTimer: ReturnType<typeof setInterval> | null = null;
let shuttingDown = false;
let shutdownPromise: Promise<StopWorkerResult> | null = null;
const inFlightTicks = new Set<Promise<void>>();
const activeJobIds = new Set<string>();

export function startWorker(): void {
  if (tickTimer !== null) return;
  shuttingDown = false;
  tickTimer = setInterval(() => { void tick(); }, TICK_INTERVAL_MS);
}

export function stopWorker(timeoutMs: number = DEFAULT_SHUTDOWN_TIMEOUT_MS): Promise<StopWorkerResult> {
  shuttingDown = true;
  if (tickTimer !== null) {
    clearInterval(tickTimer);
    tickTimer = null;
  }

  if (shutdownPromise !== null) {
    return shutdownPromise;
  }

  if (inFlightTicks.size === 0) {
    return Promise.resolve({ drained: true, unfinishedJobIds: [] });
  }

  const pending = Promise.allSettled(Array.from(inFlightTicks)).then(
    (): StopWorkerResult => ({ drained: true, unfinishedJobIds: [] }),
  );

  let timer: ReturnType<typeof setTimeout> | null = null;
  const deadline = new Promise<StopWorkerResult>((resolve) => {
    timer = setTimeout(() => {
      resolve({ drained: false, unfinishedJobIds: Array.from(activeJobIds) });
    }, Math.max(0, timeoutMs));
  });

  shutdownPromise = Promise.race([pending, deadline]).finally(() => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    shutdownPromise = null;
  });

  return shutdownPromise;
}

export function resetQueue(): void {
  shuttingDown = false;
  if (tickTimer !== null) {
    clearInterval(tickTimer);
    tickTimer = null;
  }
  shutdownPromise = null;
  inFlightTicks.clear();
  activeJobIds.clear();
  jobs.clear();
  waitingQueue.length = 0;
  deadLetterQueue.length = 0;
  retrySchedule.clear();
  completedRetentionMs = DEFAULT_COMPLETED_RETENTION_MS;
  cleanupBatchSize = DEFAULT_CLEANUP_BATCH_SIZE;
  lifetimeEnqueued = 0;
  lifetimeCompleted = 0;
  lifetimeFailed = 0;
  lifetimeDead = 0;
  lifetimePruned = 0;
}

// ---------------------------------------------------------------------------
// Retention & Cleanup
// ---------------------------------------------------------------------------

export interface PruneOptions {
  maxAgeMs?: number;
  batchSize?: number;
  now?: number;
}

export interface PruneResult {
  pruned: number;
  remainingCompleted: number;
}

/**
 * Prunes expired `completed` jobs up to `batchSize`.
 * Active, waiting/delayed, failed, and dead-letter jobs are never pruned.
 * Expired completed jobs are removed from the in-memory store, so `getJob(id)`
 * returns `undefined` for them afterward.
 */
export function pruneCompletedJobs(options: PruneOptions = {}): PruneResult {
  const maxAgeMs = Math.max(0, options.maxAgeMs ?? completedRetentionMs);
  const batchSize = Math.max(1, Math.floor(options.batchSize ?? cleanupBatchSize));
  const now = options.now ?? Date.now();

  let pruned = 0;
  let remainingCompleted = 0;

  for (const [id, job] of jobs) {
    if (job.status !== "completed") continue;
    const isExpired = now - job.updatedAt >= maxAgeMs;
    if (isExpired && pruned < batchSize) {
      jobs.delete(id);
      pruned += 1;
      lifetimePruned += 1;
    } else {
      remainingCompleted += 1;
    }
  }

  return { pruned, remainingCompleted };
}

// ---------------------------------------------------------------------------
// Metrics
// ---------------------------------------------------------------------------

export function queueMetrics() {
  const all = Array.from(jobs.values());
  const now = Date.now();
  const waiting = all.filter((j) => j.status === "waiting").length;

  let delayed = 0;
  let nextRetryAt: number | null = null;

  for (const [id, readyAt] of retrySchedule) {
    const job = jobs.get(id);
    if (!job || job.status !== "waiting") continue;
    if (readyAt > now) {
      delayed += 1;
      if (nextRetryAt === null || readyAt < nextRetryAt) {
        nextRetryAt = readyAt;
      }
    }
  }

  return {
    waiting,
    ready: waiting - delayed,
    delayed,
    nextRetryInMs: nextRetryAt !== null ? nextRetryAt - now : null,
    active: all.filter((j) => j.status === "active").length,
    completed: all.filter((j) => j.status === "completed").length,
    failed: all.filter((j) => j.status === "failed").length,
    dead: all.filter((j) => j.status === "dead").length,
    total: all.length,
    lifetime: {
      enqueued: lifetimeEnqueued,
      completed: lifetimeCompleted,
      failed: lifetimeFailed,
      dead: lifetimeDead,
      pruned: lifetimePruned,
    },
  };
}
