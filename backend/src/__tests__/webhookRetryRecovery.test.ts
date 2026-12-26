import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import nock from "nock";
import crypto from "node:crypto";
import {
  recoverPendingWebhookRetries,
  signPayload,
  startWebhookRetryWorker,
  stopWebhookRetryWorker,
} from "../services/webhookService.js";

const store = vi.hoisted(() => ({
  webhooks: [] as Array<Record<string, any>>,
  deliveries: [] as Array<Record<string, any>>,
}));

vi.mock("../db.js", () => {
  const query = vi.fn(async (statement: string, params: any[] = []) => {
    const sql = statement.replace(/\s+/g, " ").trim();

    if (sql.startsWith("WITH claimed AS")) {
      const [limit, leaseMs] = params;
      const now = Date.now();
      const due = store.deliveries
        .filter(
          (d) =>
            d.status === "pending" &&
            d.next_retry_at !== null &&
            new Date(d.next_retry_at).getTime() <= now,
        )
        .sort(
          (a, b) =>
            new Date(a.next_retry_at).getTime() -
            new Date(b.next_retry_at).getTime(),
        )
        .slice(0, limit);

      const leasedUntil = new Date(now + Number(leaseMs)).toISOString();
      for (const row of due) {
        row.next_retry_at = leasedUntil;
        row.updated_at = new Date(now).toISOString();
      }
      return { rows: due.map((row) => ({ ...row })), rowCount: due.length };
    }

    if (sql.startsWith("SELECT id, url, secret, event_types FROM webhooks WHERE id =")) {
      const row = store.webhooks.find((w) => w.id === params[0]);
      return { rows: row ? [{ ...row }] : [], rowCount: row ? 1 : 0 };
    }

    if (sql.startsWith("UPDATE webhook_deliveries") && sql.includes("status = 'success'")) {
      const row = store.deliveries.find((d) => d.id === params[2]);
      if (row) {
        Object.assign(row, {
          status: "success",
          attempts: params[0],
          last_status_code: params[1],
          last_error: null,
          next_retry_at: null,
        });
      }
      return { rows: [], rowCount: row ? 1 : 0 };
    }

    if (sql.startsWith("UPDATE webhook_deliveries") && sql.includes("Webhook deleted")) {
      const row = store.deliveries.find((d) => d.id === params[0] && d.status === "pending");
      if (row) {
        Object.assign(row, {
          status: "failed",
          last_error: "Webhook deleted",
          next_retry_at: null,
        });
      }
      return { rows: [], rowCount: row ? 1 : 0 };
    }

    if (sql.startsWith("UPDATE webhooks SET consecutive_failures = 0")) {
      const row = store.webhooks.find((w) => w.id === params[0]);
      if (row) row.consecutive_failures = 0;
      return { rows: [], rowCount: row ? 1 : 0 };
    }

    if (sql.startsWith("UPDATE webhooks SET consecutive_failures = consecutive_failures + 1")) {
      const row = store.webhooks.find((w) => w.id === params[0]);
      if (row) row.consecutive_failures += 1;
      return {
        rows: row ? [{ consecutive_failures: row.consecutive_failures }] : [],
        rowCount: row ? 1 : 0,
      };
    }

    if (sql.startsWith("UPDATE webhook_deliveries")) {
      const row = store.deliveries.find((d) => d.id === params[4]);
      if (row) {
        Object.assign(row, {
          attempts: params[0],
          last_status_code: params[1],
          last_error: params[2],
          next_retry_at: params[3],
        });
      }
      return { rows: [], rowCount: row ? 1 : 0 };
    }

    return { rows: [], rowCount: 0 };
  });

  const pool = { query };
  return { getWritePool: () => pool, getReadPool: () => pool };
});

describe("webhook retry recovery worker (issue #1721)", () => {
  beforeEach(() => {
    store.webhooks = [];
    store.deliveries = [];
    nock.cleanAll();
  });

  afterEach(() => {
    stopWebhookRetryWorker();
    vi.useRealTimers();
  });

  it("reloads updated webhook secret on recovery sweep and transitions delivery to success", async () => {
    const webhookId = crypto.randomUUID();
    const deliveryId = crypto.randomUUID();
    const oldSecret = "old-secret";
    const newSecret = "rotated-secret";

    store.webhooks.push({
      id: webhookId,
      url: "https://example.test/webhook",
      secret: oldSecret,
      event_types: [],
      consecutive_failures: 1,
    });

    store.deliveries.push({
      id: deliveryId,
      webhook_id: webhookId,
      event_id: "evt-1",
      event_type: "deposit",
      payload: { amount: "100" },
      status: "pending",
      attempts: 1,
      last_status_code: 500,
      last_error: "HTTP 500",
      next_retry_at: new Date(Date.now() - 5_000).toISOString(),
      created_at: new Date(Date.now() - 60_000).toISOString(),
      updated_at: new Date(Date.now() - 60_000).toISOString(),
    });

    // Rotate secret before recovery sweep runs
    store.webhooks[0]!.secret = newSecret;

    let receivedSig = "";
    const scope = nock("https://example.test")
      .post("/webhook")
      .reply(200, function (_uri, body) {
        receivedSig = String(this.req.headers["x-aura-signature"] ?? "");
        const expected = signPayload(newSecret, typeof body === "string" ? body : JSON.stringify(body));
        expect(receivedSig).toBe(expected);
        return { ok: true };
      });

    const claimed = await recoverPendingWebhookRetries();
    expect(claimed).toBe(1);
    expect(scope.isDone()).toBe(true);
    expect(store.deliveries[0]!.status).toBe("success");
    expect(store.deliveries[0]!.next_retry_at).toBeNull();
  });

  it("terminates delivery cleanly when the webhook has been deleted", async () => {
    const deliveryId = crypto.randomUUID();
    store.deliveries.push({
      id: deliveryId,
      webhook_id: crypto.randomUUID(),
      event_id: "evt-deleted",
      event_type: "withdraw",
      payload: { amount: "50" },
      status: "pending",
      attempts: 1,
      last_status_code: 502,
      last_error: "HTTP 502",
      next_retry_at: new Date(Date.now() - 5_000).toISOString(),
      created_at: new Date(Date.now() - 60_000).toISOString(),
      updated_at: new Date(Date.now() - 60_000).toISOString(),
    });

    const claimed = await recoverPendingWebhookRetries();
    expect(claimed).toBe(1);
    expect(store.deliveries[0]!.status).toBe("failed");
    expect(store.deliveries[0]!.last_error).toBe("Webhook deleted");
    expect(store.deliveries[0]!.next_retry_at).toBeNull();
  });

  it("prevents duplicate delivery across concurrent sweeps", async () => {
    const webhookId = crypto.randomUUID();
    store.webhooks.push({
      id: webhookId,
      url: "https://example.test/concurrent",
      secret: "sec",
      event_types: [],
      consecutive_failures: 0,
    });
    store.deliveries.push({
      id: crypto.randomUUID(),
      webhook_id: webhookId,
      event_id: "evt-concurrent",
      event_type: "deposit",
      payload: { amount: "10" },
      status: "pending",
      attempts: 1,
      last_status_code: 500,
      last_error: "HTTP 500",
      next_retry_at: new Date(Date.now() - 5_000).toISOString(),
      created_at: new Date(Date.now() - 60_000).toISOString(),
      updated_at: new Date(Date.now() - 60_000).toISOString(),
    });

    let hits = 0;
    nock("https://example.test")
      .post("/concurrent")
      .times(1)
      .reply(200, () => {
        hits += 1;
        return { ok: true };
      });

    const [a, b] = await Promise.all([
      recoverPendingWebhookRetries(),
      recoverPendingWebhookRetries(),
    ]);

    expect(a + b).toBe(1);
    expect(hits).toBe(1);
  });

  it("stops scheduled sweeps on shutdown", async () => {
    vi.useFakeTimers();
    startWebhookRetryWorker(1_000);
    stopWebhookRetryWorker();

    store.deliveries.push({
      id: crypto.randomUUID(),
      webhook_id: crypto.randomUUID(),
      event_id: "evt-stopped",
      event_type: "deposit",
      payload: {},
      status: "pending",
      attempts: 0,
      last_status_code: null,
      last_error: null,
      next_retry_at: new Date(Date.now() - 5_000).toISOString(),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });

    await vi.advanceTimersByTimeAsync(5_000);
    expect(store.deliveries[0]!.status).toBe("pending");
  });
});
