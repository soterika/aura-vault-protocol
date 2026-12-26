import { describe, it, expect, beforeEach, afterEach } from "vitest";
import nock from "nock";
import type { Job } from "bullmq";
import { signPayload } from "../services/webhookService.js";
import { processWebhookJob, type WebhookJobData } from "../services/webhookQueue.js";

describe("Webhook delivery integration (nock)", () => {
  const targetOrigin = "https://receiver.example.com";
  const targetPath = "/webhooks/vault";
  const secret = "test-hmac-secret";

  beforeEach(() => {
    nock.cleanAll();
  });

  afterEach(() => {
    nock.cleanAll();
  });

  it("delivers signed payload with X-Aura-Signature, X-Aura-Event, and X-Aura-Delivery headers", async () => {
    const payload = { event: "deposit", amount: "1000", tx_hash: "0xabc" };
    const expectedSig = signPayload(secret, JSON.stringify(payload));

    const scope = nock(targetOrigin)
      .post(targetPath, payload)
      .matchHeader("x-aura-signature", expectedSig)
      .matchHeader("x-aura-event", "deposit")
      .matchHeader("x-aura-delivery", "deliv-123")
      .reply(200, { ok: true });

    const job = {
      data: {
        deliveryId: "deliv-123",
        webhookId: "wh-1",
        url: `${targetOrigin}${targetPath}`,
        secret,
        eventType: "deposit",
        payload,
      },
    } as Job<WebhookJobData>;

    await expect(processWebhookJob(job)).resolves.toBeUndefined();
    expect(scope.isDone()).toBe(true);
  });

  it("throws on non-2xx response so BullMQ retries up to 5 times", async () => {
    nock(targetOrigin).post(targetPath).reply(503, "Service Unavailable");

    const job = {
      data: {
        deliveryId: "deliv-456",
        webhookId: "wh-1",
        url: `${targetOrigin}${targetPath}`,
        secret,
        eventType: "withdraw",
        payload: { event: "withdraw", amount: "500" },
      },
    } as Job<WebhookJobData>;

    await expect(processWebhookJob(job)).rejects.toThrow("Webhook delivery failed with HTTP 503");
  });
});
