import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import express from "express";
import request from "supertest";
import portfolioRouter, {
  clearPortfolioCache,
  getPortfolioCacheSize,
  PORTFOLIO_CACHE_MAX_ENTRIES,
  setPortfolioLoader,
} from "./portfolio.js";
import { generateTokens } from "./auth.js";

function createTestApp() {
  const app = express();

  app.use(express.json());

  app.use("/api/v1/user/portfolio", async (req, res, next) => {
    const header = req.headers.authorization;

    if (!header?.startsWith("Bearer ")) {
      res.status(401).json({ error: "Missing token" });
      return;
    }

    const token = header.slice(7);

    const { validateAccessToken } = await import("./auth.js");
    const user = await validateAccessToken(token);

    if (!user) {
      res.status(401).json({ error: "Invalid or expired token" });
      return;
    }

    (req as any).user = user;
    next();
  }, portfolioRouter);

  return app;
}

describe("User Portfolio API", () => {
  let app: express.Express;
  let accessToken: string;

  beforeEach(async () => {
    clearPortfolioCache();
    app = createTestApp();

    const tokens = await generateTokens(
      "test-user-001",
      "test-device-001",
      "free"
    );

    accessToken = tokens.accessToken;
  });

  afterEach(() => {
    setPortfolioLoader();
    // Cache is intentionally allowed to expire naturally.
  });

  it("rejects requests without authentication", async () => {
    const response = await request(app)
      .get("/api/v1/user/portfolio");

    expect(response.status).toBe(401);
    expect(response.body.error).toBe("Missing token");
  });

  it("rejects requests with an invalid token", async () => {
    const response = await request(app)
      .get("/api/v1/user/portfolio")
      .set("Authorization", "Bearer invalid-token");

    expect(response.status).toBe(401);
    expect(response.body.error).toBe("Invalid or expired token");
  });

  it("returns the authenticated user's portfolio", async () => {
    const response = await request(app)
      .get("/api/v1/user/portfolio")
      .set("Authorization", `Bearer ${accessToken}`);

    expect(response.status).toBe(200);

    expect(response.body.userId).toBe("test-user-001");
    expect(response.body.totalBalance).toBe("1050");
    expect(response.body.positions).toHaveLength(1);

    expect(response.body.positions[0]).toMatchObject({
      shares: "1000",
      underlyingBalance: "1050",
      apy: 8.5,
      yieldEarned: "50",
    });
  });

  it("uses pagination defaults", async () => {
    const response = await request(app)
      .get("/api/v1/user/portfolio")
      .set("Authorization", `Bearer ${accessToken}`);

    expect(response.status).toBe(200);

    expect(response.body.pagination).toEqual({
      page: 1,
      pageSize: 20,
      total: 1,
    });
  });

  it("accepts pagination parameters", async () => {
    const response = await request(app)
      .get("/api/v1/user/portfolio?page=1&pageSize=1")
      .set("Authorization", `Bearer ${accessToken}`);

    expect(response.status).toBe(200);

    expect(response.body.pagination).toEqual({
      page: 1,
      pageSize: 1,
      total: 1,
    });
  });

  it("returns cache MISS on first request and HIT on second request", async () => {
    const first = await request(app)
      .get("/api/v1/user/portfolio")
      .set("Authorization", `Bearer ${accessToken}`);

    expect(first.status).toBe(200);
    expect(first.headers["x-cache"]).toBe("MISS");

    const second = await request(app)
      .get("/api/v1/user/portfolio")
      .set("Authorization", `Bearer ${accessToken}`);

    expect(second.status).toBe(200);
    expect(second.headers["x-cache"]).toBe("HIT");

    expect(second.body).toEqual(first.body);
  });

  it("returns different cache entries for different pagination parameters", async () => {
    const first = await request(app)
      .get("/api/v1/user/portfolio?page=1&pageSize=20")
      .set("Authorization", `Bearer ${accessToken}`);

    const second = await request(app)
      .get("/api/v1/user/portfolio?page=1&pageSize=10")
      .set("Authorization", `Bearer ${accessToken}`);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);

    expect(first.body.pagination.pageSize).toBe(20);
    expect(second.body.pagination.pageSize).toBe(10);
  });

  it("coalesces ten parallel cold-cache reads into one query", async () => {
    let queryCount = 0;
    let releaseRead!: () => void;
    let markStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      releaseRead = resolve;
    });

    setPortfolioLoader(async (userId, page, pageSize) => {
      queryCount += 1;
      markStarted();
      await gate;
      return {
        userId,
        totalBalance: "1050",
        positions: [],
        pagination: { page, pageSize, total: 0 },
      };
    });

    const requests = Array.from({ length: 10 }, () =>
      request(app)
        .get("/api/v1/user/portfolio?page=1&pageSize=20")
        .set("Authorization", `Bearer ${accessToken}`)
    );
    const responsesPromise = Promise.all(requests);

    await started;
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(queryCount).toBe(1);

    releaseRead();
    const responses = await responsesPromise;

    expect(queryCount).toBe(1);
    for (const res of responses) {
      expect(res.status).toBe(200);
      expect(res.body.userId).toBe("test-user-001");
      expect(res.body.pagination).toEqual({ page: 1, pageSize: 20, total: 0 });
    }
  });

  it("removes pending entry on failure so the next request retries", async () => {
    let queryCount = 0;
    let rejectRead!: (err: Error) => void;
    let markStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    const gate = new Promise<never>((_, reject) => {
      rejectRead = reject;
    });

    setPortfolioLoader(async (userId, page, pageSize) => {
      queryCount += 1;
      if (queryCount === 1) {
        markStarted();
        return gate;
      }
      return {
        userId,
        totalBalance: "1050",
        positions: [],
        pagination: { page, pageSize, total: 0 },
      };
    });

    const firstBatch = Array.from({ length: 3 }, () =>
      request(app)
        .get("/api/v1/user/portfolio")
        .set("Authorization", `Bearer ${accessToken}`)
    );
    const failedResponsesPromise = Promise.all(firstBatch);

    await started;
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(queryCount).toBe(1);

    rejectRead(new Error("db connection lost"));
    const failedResponses = await failedResponsesPromise;
    for (const res of failedResponses) {
      expect(res.status).toBe(500);
    }

    const retry = await request(app)
      .get("/api/v1/user/portfolio")
      .set("Authorization", `Bearer ${accessToken}`);

    expect(queryCount).toBe(2);
    expect(retry.status).toBe(200);
    expect(retry.body.userId).toBe("test-user-001");
  });

  it("does not share pending reads across users or page sizes", async () => {
    const otherTokens = await generateTokens(
      "test-user-002",
      "test-device-002",
      "free"
    );
    let queryCount = 0;

    setPortfolioLoader(async (userId, page, pageSize) => {
      queryCount += 1;
      return {
        userId,
        totalBalance: "1050",
        positions: [],
        pagination: { page, pageSize, total: 0 },
      };
    });

    const [u1p20, u2p20, u1p10] = await Promise.all([
      request(app)
        .get("/api/v1/user/portfolio?page=1&pageSize=20")
        .set("Authorization", `Bearer ${accessToken}`),
      request(app)
        .get("/api/v1/user/portfolio?page=1&pageSize=20")
        .set("Authorization", `Bearer ${otherTokens.accessToken}`),
      request(app)
        .get("/api/v1/user/portfolio?page=1&pageSize=10")
        .set("Authorization", `Bearer ${accessToken}`),
    ]);

    expect(queryCount).toBe(3);
    expect(u1p20.body.userId).toBe("test-user-001");
    expect(u2p20.body.userId).toBe("test-user-002");
    expect(u1p10.body.pagination.pageSize).toBe(10);
  });

  it("caps retained cache entries and reclaims expired pages", async () => {
    vi.useFakeTimers();
    try {
      const otherTokens = await generateTokens(
        "test-user-002",
        "test-device-002",
        "free"
      );

      const perUserPages = Math.floor(PORTFOLIO_CACHE_MAX_ENTRIES / 2) + 10;

      for (let page = 1; page <= perUserPages; page++) {
        const res1 = await request(app)
          .get(`/api/v1/user/portfolio?page=${page}&pageSize=10`)
          .set("Authorization", `Bearer ${accessToken}`);
        expect(res1.status).toBe(200);
        expect(res1.headers["x-cache"]).toBe("MISS");

        const res2 = await request(app)
          .get(`/api/v1/user/portfolio?page=${page}&pageSize=10`)
          .set("Authorization", `Bearer ${otherTokens.accessToken}`);
        expect(res2.status).toBe(200);
        expect(res2.headers["x-cache"]).toBe("MISS");
      }

      expect(getPortfolioCacheSize()).toBeLessThanOrEqual(
        PORTFOLIO_CACHE_MAX_ENTRIES
      );

      // Earliest entry should have been deterministically evicted
      const evictedRes = await request(app)
        .get("/api/v1/user/portfolio?page=1&pageSize=10")
        .set("Authorization", `Bearer ${accessToken}`);
      expect(evictedRes.status).toBe(200);
      expect(evictedRes.headers["x-cache"]).toBe("MISS");

      // Advance clock past TTL (30_000ms) and verify expired entries are reclaimed on write
      vi.advanceTimersByTime(31_000);

      const freshRes = await request(app)
        .get("/api/v1/user/portfolio?page=999&pageSize=10")
        .set("Authorization", `Bearer ${accessToken}`);
      expect(freshRes.status).toBe(200);
      expect(freshRes.headers["x-cache"]).toBe("MISS");
      expect(getPortfolioCacheSize()).toBe(1);

      const expiredAfterTtl = await request(app)
        .get(`/api/v1/user/portfolio?page=${perUserPages}&pageSize=10`)
        .set("Authorization", `Bearer ${otherTokens.accessToken}`);
      expect(expiredAfterTtl.status).toBe(200);
      expect(expiredAfterTtl.headers["x-cache"]).toBe("MISS");
    } finally {
      vi.useRealTimers();
    }
  });
});