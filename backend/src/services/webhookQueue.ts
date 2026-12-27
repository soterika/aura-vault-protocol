/**
 * BullMQ Webhook Delivery Queue & Dead-Letter Queue — Issue #1201
 *
 * Enqueues outgoing webhook deliveries with up to 5 attempts and exponential
 * backoff, moving permanently failed deliveries to a dead-letter queue (DLQ).
 */

import { Queue, Worker, type Job, type ConnectionOptions } from "bullmq";
import { signPayload } from "./webhookService.js";
import { logger } from "../logger.js";

export const WEBHOOK_QUEUE_NAME = "webhook-delivery";
export const WEBHOOK_DLQ_NAME = "webhook-delivery-dlq";
export const MAX_WEBHOOK_ATTEMPTS = 5;

export interface WebhookJobData {
  deliveryId: string;
  webhookId: string;
  url: string;
  secret: string;
  eventType: string;
  payload: Record<string, unknown>;
}

function getRedisConnection(): ConnectionOptions {
  return {
    host: process.env.REDIS_HOST ?? "127.0.0.1",
    port: Number(process.env.REDIS_PORT ?? 6379),
    password: process.env.REDIS_PASSWORD || undefined,
    maxRetriesPerRequest: null,
  };
}

let webhookQueue: Queue<WebhookJobData> | null = null;
let webhookDlq: Queue<WebhookJobData & { failedReason?: string }> | null = null;
let webhookWorker: Worker<WebhookJobData> | null = null;

export function getWebhookQueue(): Queue<WebhookJobData> {
  if (!webhookQueue) {
    webhookQueue = new Queue<WebhookJobData>(WEBHOOK_QUEUE_NAME, {
      connection: getRedisConnection(),
      defaultJobOptions: {
        attempts: MAX_WEBHOOK_ATTEMPTS,
        backoff: {
          type: "exponential",
          delay: 10_000,
        },
        removeOnComplete: 100,
        removeOnFail: false,
      },
    });
  }
  return webhookQueue;
}

export function getWebhookDeadLetterQueue(): Queue<WebhookJobData & { failedReason?: string }> {
  if (!webhookDlq) {
    webhookDlq = new Queue<WebhookJobData & { failedReason?: string }>(WEBHOOK_DLQ_NAME, {
      connection: getRedisConnection(),
    });
  }
  return webhookDlq;
}

export async function enqueueWebhookDelivery(data: WebhookJobData): Promise<void> {
  await getWebhookQueue().add("deliver", data, {
    jobId: `webhook:${data.deliveryId}`,
  });
}

export async function processWebhookJob(job: Job<WebhookJobData>): Promise<void> {
  const { deliveryId, url, secret, eventType, payload } = job.data;
  const body = JSON.stringify(payload);
  const signature = signPayload(secret, body);

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Aura-Signature": signature,
      "X-Aura-Event": eventType,
      "X-Aura-Delivery": deliveryId,
    },
    body,
    signal: AbortSignal.timeout(10_000),
  });

  if (!response.ok) {
    throw new Error(`Webhook delivery failed with HTTP ${response.status}`);
  }
}

export function startWebhookWorker(): Worker<WebhookJobData> {
  if (webhookWorker) return webhookWorker;

  webhookWorker = new Worker<WebhookJobData>(WEBHOOK_QUEUE_NAME, processWebhookJob, {
    connection: getRedisConnection(),
    concurrency: 5,
  });

  webhookWorker.on("failed", async (job, err) => {
    if (!job) return;
    if (job.attemptsMade >= MAX_WEBHOOK_ATTEMPTS) {
      logger.error(
        { jobId: job.id, webhookId: job.data.webhookId, err: err.message },
        "[webhookQueue] Delivery exhausted retries, moving to DLQ",
      );
      await getWebhookDeadLetterQueue().add("dead-letter", {
        ...job.data,
        failedReason: err.message,
      });
    }
  });

  return webhookWorker;
}

export async function stopWebhookWorker(): Promise<void> {
  if (webhookWorker) {
    await webhookWorker.close();
    webhookWorker = null;
  }
  if (webhookQueue) {
    await webhookQueue.close();
    webhookQueue = null;
  }
  if (webhookDlq) {
    await webhookDlq.close();
    webhookDlq = null;
  }
}
