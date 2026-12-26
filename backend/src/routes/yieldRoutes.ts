import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { createYieldService, YieldSource, VaultPosition } from '../services/yieldService.js';
import { getLastRunStats, getRunHistory, isYieldWorkerRunning } from '../services/yieldWorker.js';
import { parsePagination, paginateArray } from '../middleware/paginationMiddleware.js';
import { INVALID_INPUT, INTERNAL_ERROR } from '../middleware/errorCodes.js';
import { logger } from "../logger.js";
import { getReadPool } from '../db.js';
import { getRedis } from '../redis.js';
import { config } from '../config/index.js';

const yieldService = createYieldService();

export const yieldRouter = Router();

const MAX_APY_SNAPSHOT_ROWS = 8760;

export const apyHistoryQuerySchema = z.object({
  days: z.enum(['7', '30', '90']).default('30'),
});

/**
 * Builds the SQL query for APY history snapshots.
 * Aggregates to daily averages when days > 30, otherwise returns hourly snapshots.
 */
export function buildApyHistoryQuery(days: number): { sql: string; aggregated: boolean } {
  const aggregated = days > 30;
  const sql = aggregated
    ? `SELECT date_trunc('day', snapshot_time) AS timestamp,
              AVG(apy)::float8 AS apy
       FROM apy_snapshots
       WHERE snapshot_time >= NOW() - ($1::int * INTERVAL '1 day')
       GROUP BY 1
       ORDER BY 1 ASC
       LIMIT ${MAX_APY_SNAPSHOT_ROWS}`
    : `SELECT snapshot_time AS timestamp,
              apy::float8 AS apy
       FROM apy_snapshots
       WHERE snapshot_time >= NOW() - ($1::int * INTERVAL '1 day')
       ORDER BY snapshot_time ASC
       LIMIT ${MAX_APY_SNAPSHOT_ROWS}`;
  return { sql, aggregated };
}

yieldRouter.get('/apy-history', async (req: Request, res: Response): Promise<void> => {
  const parsed = apyHistoryQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    res.failure(INVALID_INPUT, 'days must be one of 7, 30, or 90', 400);
    return;
  }

  const days = Number(parsed.data.days);
  const cacheKey = `yield:apy-history:${days}`;

  try {
    const redis = getRedis();
    if (redis) {
      const cached = await redis.get(cacheKey);
      if (cached) {
        res.success(JSON.parse(cached));
        return;
      }
    }
  } catch (err) {
    logger.warn({ err }, '[yield/apy-history] Redis cache read failed');
  }

  try {
    const { sql } = buildApyHistoryQuery(days);
    const { rows } = await getReadPool().query<{ timestamp: Date | string; apy: number }>(sql, [days]);

    const to = new Date();
    const from = new Date(to.getTime() - days * 24 * 60 * 60 * 1000);
    const payload = {
      snapshots: rows.map((row) => ({
        timestamp: row.timestamp instanceof Date ? row.timestamp.toISOString() : String(row.timestamp),
        apy: Number(row.apy),
      })),
      period: {
        from: from.toISOString(),
        to: to.toISOString(),
        days,
      },
    };

    try {
      const redis = getRedis();
      if (redis) {
        await redis.set(cacheKey, JSON.stringify(payload), 'EX', config.cache.apiTtl);
      }
    } catch (err) {
      logger.warn({ err }, '[yield/apy-history] Redis cache write failed');
    }

    res.success(payload);
  } catch (error) {
    logger.error({ err: error }, '[yield/apy-history]');
    res.failure(INTERNAL_ERROR, 'APY history is temporarily unavailable', 503);
  }
});

yieldRouter.get('/history', async (req: Request, res: Response): Promise<void> => {
  const days = req.query.days === undefined ? 30 : Number(req.query.days);
  if (!Number.isInteger(days) || days < 1 || days > 3650) {
    res.failure(INVALID_INPUT, 'days must be an integer from 1 to 3650', 400);
    return;
  }
  try {
    const { rows } = await getReadPool().query(
      `SELECT date_trunc('day', calc_date) AS date,
              AVG(effective_apy)::float8 AS apy,
              SUM(daily_yield)::float8 AS daily_yield
       FROM yield_calculations
       WHERE calc_date >= NOW() - ($1::int * INTERVAL '1 day')
       GROUP BY 1 ORDER BY 1 ASC`,
      [days],
    );
    res.success({ history: rows });
  } catch (error) {
    logger.error({ err: error }, '[yield/history]');
    res.failure(INTERNAL_ERROR, 'Yield history is temporarily unavailable', 503);
  }
});

yieldRouter.get('/apy-history', async (req: Request, res: Response): Promise<void> => {
  const days = req.query.days === undefined ? 30 : Number(req.query.days);
  if (!Number.isInteger(days) || days < 1 || days > 3650) {
    res.failure(INVALID_INPUT, 'days must be an integer from 1 to 3650', 400);
    return;
  }
  try {
    const { rows } = await getReadPool().query(
      `SELECT date_trunc('day', snapshot_time) AS date,
              AVG(apy)::float8 AS apy
       FROM apy_snapshots
       WHERE snapshot_time >= NOW() - ($1::int * INTERVAL '1 day')
       GROUP BY 1
       ORDER BY 1 ASC`,
      [days],
    );
    res.success({ history: rows, days });
  } catch (error) {
    logger.error({ err: error }, '[yield/apy-history]');
    res.failure(INTERNAL_ERROR, 'APY history is temporarily unavailable', 503);
  }
});

yieldRouter.post('/calculate', async (req: Request, res: Response): Promise<void> => {
  const { positions, sources, calcDate } = req.body as {
    positions: VaultPosition[];
    sources: YieldSource[];
    calcDate?: string;
  };

  if (!Array.isArray(positions) || !Array.isArray(sources)) {
    res.failure(INVALID_INPUT, 'positions and sources arrays are required', 400);
    return;
  }

  try {
    const date = calcDate ? new Date(calcDate) : new Date();
    const result = await yieldService.processBatch(positions, sources, date);
    res.success(result);
  } catch (err) {
    logger.error({ err: err }, '[yield/calculate]');
    res.failure(INTERNAL_ERROR, 'Yield calculation failed', 500);
  }
});

yieldRouter.post('/backfill', async (req: Request, res: Response): Promise<void> => {
  const { positions, sources, startDate, endDate } = req.body as {
    positions: VaultPosition[];
    sources: YieldSource[];
    startDate: string;
    endDate: string;
  };

  if (!Array.isArray(positions) || !Array.isArray(sources) || !startDate || !endDate) {
    res.failure(INVALID_INPUT, 'positions, sources, startDate, and endDate are required', 400);
    return;
  }

  const start = new Date(startDate);
  const end = new Date(endDate);
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || start > end) {
    res.failure(INVALID_INPUT, 'Invalid date range', 400);
    return;
  }

  try {
    const results = await yieldService.backfill(positions, sources, start, end);
    res.success({ slots: results.length, results });
  } catch (err) {
    logger.error({ err: err }, '[yield/backfill]');
    res.failure(INTERNAL_ERROR, 'Backfill failed', 500);
  }
});

yieldRouter.get('/stats', async (req: Request, res: Response): Promise<void> => {
  const { limit, cursor } = parsePagination(req);

  try {
    const [lastRun, allHistory] = await Promise.all([
      getLastRunStats(),
      getRunHistory(100),
    ]);

    const { data, nextCursor } = paginateArray(
      allHistory,
      (item, index) => ({
        id: String(index),
        timestamp: typeof item.lastRunAt === 'string' ? item.lastRunAt : '0',
      }),
      limit,
      cursor,
    );

    res.success({
      workerRunning: isYieldWorkerRunning(),
      lastRun,
      data,
      nextCursor,
    });
  } catch (err) {
    logger.error({ err: err }, '[yield/stats]');
    res.failure(INTERNAL_ERROR, 'Failed to retrieve yield stats', 500);
  }
});
