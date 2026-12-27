/**
 * Transaction Queue Retention Tests — Issue #1668
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  enqueue,
  getJob,
  getDeadLetterJobs,
  queueMetrics,
  setProcessor,
  tick,
  resetQueue,
  configureRetention,
  pruneCompletedJobs,
} from "./queue.js";

beforeEach(() => {
  resetQueue();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("completed job retention", () => {
  it("prunes expired completed jobs in bounded batches and returns undefined on lookup", async () => {
    setProcessor(async (job) => `tx_${job.id}`);
    configureRetention({ completedRetentionMs: 60_000, cleanupBatchSize: 2 });

    const j1 = enqueue({ type: "deposit", walletAddress: "GA1", amount: "10" });
    const j2 = enqueue({ type: "deposit", walletAddress: "GA2", amount: "20" });
    const j3 = enqueue({ type: "deposit", walletAddress: "GA3", amount: "30" });

    await tick();
    await tick();
    await tick();

    // Advance past retention cutoff
    vi.advanceTimersByTime(60_000);

    const first = pruneCompletedJobs();
    expect(first).toEqual({ pruned: 2, remainingCompleted: 1 });
    expect(getJob(j1.id)).toBeUndefined();
    expect(getJob(j2.id)).toBeUndefined();
    expect(getJob(j3.id)?.status).toBe("completed");

    const second = pruneCompletedJobs();
    expect(second).toEqual({ pruned: 1, remainingCompleted: 0 });
    expect(getJob(j3.id)).toBeUndefined();

    const metrics = queueMetrics();
    expect(metrics.completed).toBe(0);
    expect(metrics.total).toBe(0);
    expect(metrics.lifetime.completed).toBe(3);
    expect(metrics.lifetime.pruned).toBe(3);
  });

  it("keeps active, delayed, and dead-letter jobs intact across repeated cleanup at cutoff", async () => {
    configureRetention({ completedRetentionMs: 60_000, cleanupBatchSize: 10 });

    // 1. Completed job (will expire)
    setProcessor(async () => "ok");
    const completedJob = enqueue({ type: "deposit", walletAddress: "GA_DONE", amount: "10" });
    await tick();

    // 2. Dead-letter job (3 failures)
    setProcessor(async () => {
      throw new Error("boom");
    });
    const deadJob = enqueue({ type: "withdrawal", walletAddress: "GA_DEAD", amount: "20" });
    for (let i = 0; i < 3; i++) {
      await tick();
      vi.advanceTimersByTime(10_000);
    }
    expect(getJob(deadJob.id)?.status).toBe("dead");

    // 3. Delayed job (waiting for retry)
    const delayedJob = enqueue({ type: "claim", walletAddress: "GA_DELAY", amount: "30" });
    await tick();
    expect(getJob(delayedJob.id)?.status).toBe("waiting");

    // 4. Active job (in-flight processor)
    let resolveActive!: (val: string) => void;
    setProcessor(
      () =>
        new Promise<string>((resolve) => {
          resolveActive = resolve;
        }),
    );
    const activeJob = enqueue({ type: "deposit", walletAddress: "GA_ACT", amount: "40" });
    const activeTick = tick();
    expect(getJob(activeJob.id)?.status).toBe("active");

    // Advance to the exact retention cutoff for the completed job
    vi.advanceTimersByTime(60_000);

    // Run cleanup twice
    const first = pruneCompletedJobs();
    const second = pruneCompletedJobs();

    expect(first).toEqual({ pruned: 1, remainingCompleted: 0 });
    expect(second).toEqual({ pruned: 0, remainingCompleted: 0 });

    // Completed job is gone; protected jobs remain intact and lookable
    expect(getJob(completedJob.id)).toBeUndefined();
    expect(getJob(activeJob.id)?.status).toBe("active");
    expect(getJob(delayedJob.id)?.status).toBe("waiting");
    expect(getJob(deadJob.id)?.status).toBe("dead");
    expect(getDeadLetterJobs().map((j) => j.id)).toContain(deadJob.id);

    const metrics = queueMetrics();
    expect(metrics.completed).toBe(0);
    expect(metrics.active).toBe(1);
    expect(metrics.waiting).toBe(1);
    expect(metrics.dead).toBe(1);
    expect(metrics.total).toBe(3);
    expect(metrics.lifetime.completed).toBe(1);
    expect(metrics.lifetime.dead).toBe(1);
    expect(metrics.lifetime.pruned).toBe(1);

    // Clean up in-flight promise
    resolveActive("done");
    await activeTick;
  });
});
