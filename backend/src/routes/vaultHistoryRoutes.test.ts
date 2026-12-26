import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";
import { Keypair } from "@stellar/stellar-sdk";

const { mockQuery } = vi.hoisted(() => ({
  mockQuery: vi.fn(),
}));

vi.mock("../db.js", () => ({
  getReadPool: () => ({ query: mockQuery }),
  getWritePool: () => ({ query: mockQuery }),
}));

vi.mock("../cache.js", () => ({
  cacheGet: vi.fn().mockResolvedValue(null),
  cacheSet: vi.fn().mockResolvedValue(undefined),
  NS: {
    VAULT_SIMULATE: "vault:simulate",
    USER_VOLUME: "user:volume",
    VAULT_STATS: "vault:stats",
  },
}));

vi.mock("../middleware/rateLimitMiddleware.js", () => ({
  ipRateLimiter: () => (_req: express.Request, _res: express.Response, next: express.NextFunction) => next(),
}));

import { vaultRouter } from "./vaultRoutes.js";

function createApp() {
  const app = express();
  app.use(express.json());
  app.use("/api/v1/vault", vaultRouter);
  return app;
}

describe("GET /api/v1/vault/history", () => {
  const validAddress = Keypair.random().publicKey();

  beforeEach(() => {
    mockQuery.mockReset();
  });

  it("returns paginated history for a valid Stellar address", async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ total: "1" }] })
      .mockResolvedValueOnce({
        rows: [
          {
            id: "1",
            event_type: "deposit",
            amount: "1000000",
            shares: "998000",
            value: { amount: "1000000", shares: "998000" },
            transaction_hash: "abc123",
            ledger_sequence: 12345,
            created_at: new Date("2026-10-20T21:00:00Z"),
          },
        ],
      });

    const app = createApp();
    const res = await request(app)
      .get("/api/v1/vault/history")
      .query({ address: validAddress, page: 1, pageSize: 25 });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toEqual([
      {
        id: "1",
        type: "deposit",
        amount: "1000000",
        shares: "998000",
        txHash: "abc123",
        ledger: 12345,
        timestamp: "2026-10-20T21:00:00.000Z",
      },
    ]);
    expect(res.body.pagination).toEqual({
      page: 1,
      pageSize: 25,
      total: 1,
      totalPages: 1,
      hasNext: false,
      hasPrev: false,
    });
  });

  it("passes type and date filters to the SQL query", async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ total: "0" }] })
      .mockResolvedValueOnce({ rows: [] });

    const app = createApp();
    const res = await request(app).get("/api/v1/vault/history").query({
      address: validAddress,
      type: "withdraw",
      from: "2026-01-01",
      to: "2026-12-31",
      page: 2,
      pageSize: 10,
    });

    expect(res.status).toBe(200);
    expect(mockQuery).toHaveBeenCalledTimes(2);
    expect(mockQuery.mock.calls[0][1]).toEqual([
      validAddress,
      "withdraw",
      "2026-01-01",
      "2026-12-31",
    ]);
    expect(mockQuery.mock.calls[1][1]).toEqual([
      validAddress,
      "withdraw",
      "2026-01-01",
      "2026-12-31",
      10,
      10,
    ]);
  });

  it("returns 400 for missing or invalid Stellar address", async () => {
    const app = createApp();
    const res = await request(app)
      .get("/api/v1/vault/history")
      .query({ address: "INVALID_ADDRESS" });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("returns 400 when pageSize exceeds 100", async () => {
    const app = createApp();
    const res = await request(app)
      .get("/api/v1/vault/history")
      .query({ address: validAddress, pageSize: 101 });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });
});
