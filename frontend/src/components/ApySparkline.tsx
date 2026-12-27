import React, { useEffect, useState } from "react";

export interface ApyDataPoint {
  date: string;
  apy: number;
}

export interface ApySparklineProps {
  /** Initial timeframe in days */
  defaultDays?: 7 | 30 | 90;
  /** Optional preloaded data points (useful for SSR or testing) */
  initialData?: ApyDataPoint[];
  /** Optional additional className */
  className?: string;
}

const TIMEFRAMES: Array<7 | 30 | 90> = [7, 30, 90];
const SVG_WIDTH = 240;
const SVG_HEIGHT = 48;
const PADDING = 4;

export default function ApySparkline({
  defaultDays = 30,
  initialData,
  className = "",
}: ApySparklineProps) {
  const [days, setDays] = useState<7 | 30 | 90>(defaultDays);
  const [data, setData] = useState<ApyDataPoint[]>(initialData ?? []);
  const [loading, setLoading] = useState<boolean>(!initialData);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  useEffect(() => {
    if (initialData && days === defaultDays) {
      return;
    }
    let cancelled = false;
    setLoading(true);
    fetch(`/api/v1/yield/apy-history?days=${days}`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("Failed to load"))))
      .then((json) => {
        if (!cancelled) {
          const rows = json?.data?.history ?? json?.history ?? [];
          setData(Array.isArray(rows) ? rows : []);
          setHoveredIdx(null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setData([]);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [days, defaultDays, initialData]);

  const values = data.map((d) => Number(d.apy)).filter((v) => Number.isFinite(v));
  const minApy = values.length > 0 ? Math.min(...values) : 0;
  const maxApy = values.length > 0 ? Math.max(...values) : 0;
  const avgApy = values.length > 0 ? values.reduce((a, b) => a + b, 0) / values.length : 0;
  const range = maxApy - minApy || 1;

  const points = data.map((d, idx) => {
    const x =
      data.length > 1
        ? PADDING + (idx / (data.length - 1)) * (SVG_WIDTH - PADDING * 2)
        : SVG_WIDTH / 2;
    const y =
      SVG_HEIGHT -
      PADDING -
      ((Number(d.apy) - minApy) / range) * (SVG_HEIGHT - PADDING * 2);
    return { x, y, date: d.date, apy: Number(d.apy) };
  });

  const polylinePoints = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  const hoveredPoint = hoveredIdx !== null ? points[hoveredIdx] : null;

  const formatDate = (iso: string) => {
    const parsed = new Date(iso);
    return Number.isNaN(parsed.getTime())
      ? iso
      : parsed.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  };

  return (
    <div className={`mt-2 w-full ${className}`} data-testid="apy-sparkline">
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
          APY History ({days}d)
        </span>
        <div className="flex items-center gap-1" role="group" aria-label="APY history timeframe">
          {TIMEFRAMES.map((tf) => (
            <button
              key={tf}
              type="button"
              onClick={() => setDays(tf)}
              aria-pressed={days === tf}
              className={`rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                days === tf
                  ? "bg-emerald-600 text-white dark:bg-emerald-500"
                  : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700"
              }`}
            >
              {tf}d
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="h-12 w-full animate-pulse rounded bg-zinc-100 dark:bg-zinc-800" />
      ) : data.length === 0 ? (
        <p className="text-xs text-zinc-500 dark:text-zinc-400">No APY history available.</p>
      ) : (
        <>
          {/* Text summary for very small screens */}
          <p className="text-xs text-zinc-600 dark:text-zinc-300 sm:hidden" data-testid="apy-sparkline-summary">
            {days}d APY: {minApy.toFixed(2)}% – {maxApy.toFixed(2)}% (avg {avgApy.toFixed(2)}%)
          </p>

          {/* Pure SVG sparkline for larger screens */}
          <div className="relative hidden sm:block">
            <svg
              viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
              className="h-12 w-full overflow-visible"
              role="img"
              aria-label={`APY history sparkline over ${days} days`}
            >
              <polyline
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="text-emerald-600 dark:text-emerald-400"
                points={polylinePoints}
              />
              {points.map((p, idx) => (
                <circle
                  key={`${p.date}-${idx}`}
                  cx={p.x}
                  cy={p.y}
                  r={hoveredIdx === idx ? 4 : 6}
                  fill={hoveredIdx === idx ? "currentColor" : "transparent"}
                  className="cursor-pointer text-emerald-600 dark:text-emerald-400"
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  onFocus={() => setHoveredIdx(idx)}
                  onBlur={() => setHoveredIdx(null)}
                  tabIndex={0}
                  aria-label={`${formatDate(p.date)}: ${p.apy.toFixed(2)}% APY`}
                />
              ))}
            </svg>

            {hoveredPoint && (
              <div
                role="tooltip"
                className="pointer-events-none absolute -top-7 left-1/2 -translate-x-1/2 whitespace-nowrap rounded bg-zinc-900 px-2 py-0.5 text-[11px] font-medium text-white shadow dark:bg-zinc-100 dark:text-zinc-900"
              >
                {formatDate(hoveredPoint.date)}: {hoveredPoint.apy.toFixed(2)}%
              </div>
            )}
          </div>

          {/* Accessible data table */}
          <table className="sr-only" aria-label={`APY history data for the last ${days} days`}>
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">APY (%)</th>
              </tr>
            </thead>
            <tbody>
              {data.map((row, idx) => (
                <tr key={`${row.date}-${idx}`}>
                  <td>{formatDate(row.date)}</td>
                  <td>{Number(row.apy).toFixed(2)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}
