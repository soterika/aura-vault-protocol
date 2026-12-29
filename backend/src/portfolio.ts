import express from "express";
import rateLimit from "express-rate-limit";
import { logger } from "./logger.js";

const router = express.Router();

interface VaultPosition {
  contractId: string;
  shares: string;
  underlyingBalance: string;
  apy: number;
  yieldEarned: string;
}

interface PortfolioResponse {
  userId: string;
  totalBalance: string;
  positions: VaultPosition[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
  };
}

const cache = new Map<
  string,
  { data: PortfolioResponse; expiresAt: number }
>();

const CACHE_TTL_MS = 30_000;
export const PORTFOLIO_CACHE_MAX_ENTRIES = 100;

export type PortfolioLoader = (
  userId: string,
  page: number,
  pageSize: number
) => Promise<PortfolioResponse>;

const inFlight = new Map<string, Promise<PortfolioResponse>>();

export function clearPortfolioCache(): void {
  cache.clear();
  inFlight.clear();
}

export function getPortfolioCacheSize(): number {
  return cache.size;
}

function setCacheEntry(
  cacheKey: string,
  data: PortfolioResponse,
  now: number
): void {
  for (const [key, entry] of cache) {
    if (entry.expiresAt <= now) {
      cache.delete(key);
    }
  }

  if (cache.has(cacheKey)) {
    cache.delete(cacheKey);
  }

  while (cache.size >= PORTFOLIO_CACHE_MAX_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey === undefined) {
      break;
    }
    cache.delete(oldestKey);
  }

  cache.set(cacheKey, {
    data,
    expiresAt: now + CACHE_TTL_MS,
  });
}

const portfolioLimiter = rateLimit({
  windowMs: 60_000,
  max: 100,
  keyGenerator: (req) =>
    (req as any).user?.sub ?? "anonymous",
  message: { error: "Rate limit exceeded" },
});
function buildPortfolio(
  userId: string,
  page: number,
  pageSize: number
): PortfolioResponse {
  const allPositions: VaultPosition[] = [
    {
      contractId:
        process.env.VAULT_CONTRACT_ID ?? "CAURA_VAULT_TESTNET",
      shares: "1000",
      underlyingBalance: "1050",
      apy: 8.5,
      yieldEarned: "50",
    },
  ];

  const total = allPositions.length;
  const start = (page - 1) * pageSize;

  const positions = allPositions.slice(
    start,
    start + pageSize
  );

  const totalBalance = positions
    .reduce(
      (sum, position) =>
        sum + BigInt(position.underlyingBalance),
      0n
    )
    .toString();

  return {
    userId,
    totalBalance,
    positions,
    pagination: {
      page,
      pageSize,
      total,
    },
  };
}

const defaultPortfolioLoader: PortfolioLoader = async (
  userId,
  page,
  pageSize
) => buildPortfolio(userId, page, pageSize);

let portfolioLoader: PortfolioLoader = defaultPortfolioLoader;

export function setPortfolioLoader(loader?: PortfolioLoader): void {
  portfolioLoader = loader ?? defaultPortfolioLoader;
}

router.get(
  "/",
  portfolioLimiter,
  async (req: express.Request, res: express.Response) => {
    const user = (req as any).user;

    if (!user?.sub) {
      res.status(401).json({
        error: "Unauthorized",
      });
      return;
    }

    const userId: string = user.sub;

    const page = Math.max(
      1,
      parseInt(String(req.query.page ?? "1"), 10) || 1
    );

    const pageSize = Math.min(
      100,
      Math.max(
        1,
        parseInt(String(req.query.pageSize ?? "20"), 10) || 20
      )
    );

    const cacheKey = `${userId}:${page}:${pageSize}`;

    const now = Date.now();
    const cached = cache.get(cacheKey);

    if (cached) {
      if (cached.expiresAt > now) {
        cache.delete(cacheKey);
        cache.set(cacheKey, cached);
        res.setHeader("X-Cache", "HIT");
        res.json(cached.data);
        return;
      }
      cache.delete(cacheKey);
    }

    let pending = inFlight.get(cacheKey);
    if (!pending) {
      pending = portfolioLoader(userId, page, pageSize)
        .then((data) => {
          setCacheEntry(cacheKey, data, Date.now());
          return data;
        })
        .finally(() => {
          inFlight.delete(cacheKey);
        });
      inFlight.set(cacheKey, pending);
    }

    try {
      const data = await pending;

      res.setHeader("X-Cache", "MISS");
      res.json(data);
    } catch (err) {
      logger.error({ err: err }, "[portfolio]");

      res.status(500).json({
        error: "Internal server error",
      });
    }
  }
);

export default router;