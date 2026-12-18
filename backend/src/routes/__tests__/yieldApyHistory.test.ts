import { describe, it, expect } from 'vitest';
import { apyHistoryQuerySchema, buildApyHistoryQuery } from '../yieldRoutes.js';

describe('GET /api/v1/yield/apy-history', () => {
  describe('apyHistoryQuerySchema', () => {
    it('accepts valid days enum values 7, 30, 90', () => {
      expect(apyHistoryQuerySchema.parse({ days: '7' })).toEqual({ days: '7' });
      expect(apyHistoryQuerySchema.parse({ days: '30' })).toEqual({ days: '30' });
      expect(apyHistoryQuerySchema.parse({ days: '90' })).toEqual({ days: '90' });
    });

    it('defaults days to 30 when omitted', () => {
      expect(apyHistoryQuerySchema.parse({})).toEqual({ days: '30' });
    });

    it('rejects unsupported days values', () => {
      expect(apyHistoryQuerySchema.safeParse({ days: '14' }).success).toBe(false);
      expect(apyHistoryQuerySchema.safeParse({ days: '365' }).success).toBe(false);
      expect(apyHistoryQuerySchema.safeParse({ days: 'abc' }).success).toBe(false);
    });
  });

  describe('buildApyHistoryQuery', () => {
    it('returns hourly query with LIMIT 8760 for windows <= 30 days', () => {
      const q7 = buildApyHistoryQuery(7);
      expect(q7.aggregated).toBe(false);
      expect(q7.sql).toContain('FROM apy_snapshots');
      expect(q7.sql).not.toContain('date_trunc');
      expect(q7.sql).toContain('LIMIT 8760');

      const q30 = buildApyHistoryQuery(30);
      expect(q30.aggregated).toBe(false);
      expect(q30.sql).not.toContain('date_trunc');
      expect(q30.sql).toContain('LIMIT 8760');
    });

    it('aggregates to daily average with LIMIT 8760 for windows > 30 days', () => {
      const q90 = buildApyHistoryQuery(90);
      expect(q90.aggregated).toBe(true);
      expect(q90.sql).toContain("date_trunc('day', snapshot_time)");
      expect(q90.sql).toContain('AVG(apy)::float8');
      expect(q90.sql).toContain('GROUP BY 1');
      expect(q90.sql).toContain('LIMIT 8760');
    });
  });
});
