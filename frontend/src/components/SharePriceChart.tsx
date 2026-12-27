"use client";

/**
 * SharePriceChart — #247
 *
 * Line chart showing historical vault share price over selectable time windows.
 *
 * Acceptance criteria:
 *  ✓ Toggle buttons: 7D / 30D / 90D
 *  ✓ Responsive container — full width on all screens
 *  ✓ Tooltip on hover showing exact price and date
 *  ✓ Y-axis auto-scales to data range
 *  ✓ Smooth curve interpolation (tension: 0.4)
 *  ✓ Loading skeleton while data fetches
 *  ✓ Data sourced from /api/vault/history endpoint (falls back to mock)
 */

import { useState, useEffect, useRef } from "react";
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip as ChartTooltip,
  Legend,
  Filler,
  type TooltipItem,
  type ChartOptions,
} from "chart.js";
import { Line } from "react-chartjs-2";

// Register chart.js modules once
ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  ChartTooltip,
  Legend,
  Filler
);

// ─── Types ─────────────────────────────────────────────────────────────────

type Window = "7D" | "30D" | "90D";

interface PricePoint {
  timestamp: number; // epoch ms
  price: number | null;     // price per share
}

// ─── Mock data generator ───────────────────────────────────────────────────

function generateMockHistory(days: number): PricePoint[] {
  const points: PricePoint[] = [];
  const now = Date.now();
  // Start ~1.0 and trend up slightly with noise
  let price = 1.0 + Math.random() * 0.01;
  for (let i = days; i >= 0; i--) {
    const ts = now - i * 86_400_000;
    // random walk with slight upward drift
    price = Math.max(0.9, price + (Math.random() - 0.48) * 0.003);
    points.push({ timestamp: ts, price: parseFloat(price.toFixed(6)) });
  }
  return points;
}

const WINDOW_DAYS: Record<Window, number> = {
  "7D": 7,
  "30D": 30,
  "90D": 90,
};

const DAY = 86_400_000;

function withGaps(samples: PricePoint[]): PricePoint[] {
  const result: PricePoint[] = [];
  for (const sample of [...samples].sort((a, b) => a.timestamp - b.timestamp)) {
    if (!Number.isFinite(new Date(sample.timestamp).getTime())) continue;
    const previous = result[result.length - 1];
    if (previous) {
      const end = Math.floor(sample.timestamp / DAY);
      const start = Math.floor(previous.timestamp / DAY) + 1;
      for (let day = Math.max(start, end - 90); day < end; day++) {
        result.push({ timestamp: day * DAY, price: null });
      }
    }
    result.push({ timestamp: sample.timestamp, price: Number.isFinite(sample.price) ? sample.price : null });
  }
  return result;
}

const date = (point: PricePoint) => new Date(point.timestamp).toISOString().slice(0, 10);
const price = (point: PricePoint) => point.price?.toFixed(6) ?? "Gap";

function PriceDetails({ points, range }: { points: PricePoint[]; range: Window }) {
  const first = points[0];
  const last = points[points.length - 1];
  const delta = points.length < 2 || first.price === null || last.price === null
    ? null : Number((last.price - first.price).toFixed(6));
  const change = delta === null ? "Unavailable" : delta === 0 ? "Unchanged (0.000000)"
    : (delta > 0 ? "+" : "") + delta.toFixed(6);
  const gaps = points.filter((point) => point.price === null).length;
  return (
    <div className="mt-4 space-y-2 text-sm tabular-nums">
      <p role="status">
        {range} · Start ({date(first)} UTC) {price(first)} · End ({date(last)} UTC) {price(last)}
        {" · "}Change: {change}{gaps > 0 && ` · Gaps: ${gaps}`}
      </p>
      <details>
        <summary className="cursor-pointer font-medium">View price data ({range})</summary>
        <table className="mt-2 w-full text-left">
          <caption className="sr-only">{range} share price history</caption>
          <thead><tr><th scope="col">Date (UTC)</th><th scope="col">Share price</th></tr></thead>
          <tbody>
            {points.map((point, index) => (
              <tr key={index}>
                <th scope="row" className="font-normal">{date(point)}</th>
                <td>{price(point)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

// ─── Skeleton ──────────────────────────────────────────────────────────────

function ChartSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading share price chart"
      className="w-full h-64 rounded-lg skeleton"
    />
  );
}

// ─── Component ─────────────────────────────────────────────────────────────

/**
 * SharePriceChart
 *
 * Renders vault share price history sourced from `/api/vault/history`.
 * Falls back to labelled mock data if the endpoint is unavailable.
 *
 * Playwright / Cypress selectors:
 *   data-cy="share-price-chart"        – outer wrapper
 *   data-cy="window-btn-7D"            – 7-day toggle button
 *   data-cy="window-btn-30D"           – 30-day toggle button
 *   data-cy="window-btn-90D"           – 90-day toggle button
 *   data-cy="chart-canvas"             – the <canvas> element
 */
export default function SharePriceChart() {
  const [activeWindow, setActiveWindow] = useState<Window>("30D");
  const [history, setHistory] = useState<{ range: Window; points: PricePoint[]; demo: boolean }>();
  const chartRef = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    const days = WINDOW_DAYS[activeWindow];
    async function load() {
      try {
        const response = await fetch(`/api/vault/history?days=${days}`, { signal: controller.signal });
        const demo = response.status === 404;
        if (!response.ok && !demo) throw new Error();
        const json = demo ? generateMockHistory(days) : await response.json();
        const raw = Array.isArray(json) ? json : json.history ?? json.data ?? [];
        if (!controller.signal.aborted) setHistory({ range: activeWindow, points: withGaps(raw), demo });
      } catch {
        if (!controller.signal.aborted) setHistory({ range: activeWindow, points: [], demo: false });
      }
    }
    void load();
    return () => controller.abort();
  }, [activeWindow]);

  const data = history?.range === activeWindow ? history.points : null;
  const loading = !data;
  const error = data?.length === 0 ? "Share price history unavailable." : null;
  const labels = data?.map(date) ?? [];

  const prices = data ? data.map((p) => p.price) : [];

  const chartData = {
    labels,
    datasets: [
      {
        label: "Share Price",
        data: prices,
        borderColor: "rgb(99, 102, 241)",        // indigo-500
        backgroundColor: "rgba(99, 102, 241, 0.08)",
        borderWidth: 2,
        fill: true,
        spanGaps: false,
        pointRadius: 2,
        pointHoverRadius: 5,
        pointHoverBackgroundColor: "rgb(99, 102, 241)",
        pointHoverBorderColor: "#fff",
        pointHoverBorderWidth: 2,
        tension: 0.4,
      },
    ],
  };

  const chartOptions: ChartOptions<"line"> = {
    responsive: true,
    maintainAspectRatio: false,
    interaction: {
      mode: "index",
      intersect: false,
    },
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: "rgba(15, 15, 25, 0.92)",
        padding: 12,
        titleColor: "rgba(255,255,255,0.7)",
        bodyColor: "#fff",
        borderColor: "rgba(99, 102, 241, 0.4)",
        borderWidth: 1,
        displayColors: false,
        callbacks: {
          title(items: TooltipItem<"line">[]) {
            if (!items.length || !data) return "";
            const pt = data[items[0].dataIndex];
            return new Date(pt.timestamp).toLocaleDateString("en-US", {
              timeZone: "UTC",
              weekday: "short",
              year: "numeric",
              month: "short",
              day: "numeric",
            });
          },
          label(item: TooltipItem<"line">) {
            return `Price: ${Number(item.parsed.y).toFixed(6)}`;
          },
        },
      },
    },
    scales: {
      x: {
        grid: { display: false },
        border: { display: false },
        ticks: {
          color: "rgba(120,120,140,0.8)",
          maxTicksLimit: activeWindow === "7D" ? 7 : activeWindow === "30D" ? 10 : 12,
          maxRotation: 0,
        },
      },
      y: {
        beginAtZero: false,
        border: { display: false },
        grid: {
          color: "rgba(120,120,140,0.12)",
        },
        ticks: {
          color: "rgba(120,120,140,0.8)",
          callback(val: number | string) {
            return Number(val).toFixed(4);
          },
        },
      },
    },
  };

  // ── Render ──────────────────────────────────────────────────────────────

  return (
    <section
      data-cy="share-price-chart"
      aria-label="Share price history"
      className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 p-5"
    >
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-5">
        <div>
          <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-50">
            Share Price History
          </h2>
          {!loading && data && data.length > 0 && (
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              {history?.demo && "Demo data · "}Latest:{" "}
              <span className="font-mono font-semibold text-zinc-800 dark:text-zinc-200">
                {price(data[data.length - 1])}
              </span>
            </p>
          )}
        </div>

        {/* Window toggle buttons */}
        <div
          role="group"
          aria-label="Select time window"
          className="flex gap-1 rounded-lg border border-zinc-200 dark:border-zinc-700 p-0.5 bg-zinc-50 dark:bg-zinc-800 self-start"
        >
          {(["7D", "30D", "90D"] as Window[]).map((w) => (
            <button
              key={w}
              type="button"
              data-cy={`window-btn-${w}`}
              onClick={() => setActiveWindow(w)}
              aria-pressed={activeWindow === w}
              className={[
                "px-3 py-1.5 text-xs font-semibold rounded-md transition-colors duration-150",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500",
                activeWindow === w
                  ? "bg-white dark:bg-zinc-700 text-zinc-900 dark:text-zinc-50 shadow-sm"
                  : "text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200",
              ].join(" ")}
            >
              {w}
            </button>
          ))}
        </div>
      </div>

      {/* Chart area */}
      <div className="w-full h-64 relative">
        {loading ? (
          <ChartSkeleton />
        ) : error ? (
          <div
            role="alert"
            className="flex items-center justify-center h-full text-sm text-zinc-500 dark:text-zinc-400"
          >
            {error}
          </div>
        ) : (
          <Line
            ref={chartRef}
            data={chartData}
            options={chartOptions}
            data-cy="chart-canvas"
            aria-label={`Share price line chart for the last ${WINDOW_DAYS[activeWindow]} days`}
          />
        )}
      </div>
      {data && data.length > 0 && <PriceDetails points={data} range={activeWindow} />}
    </section>
  );
}
