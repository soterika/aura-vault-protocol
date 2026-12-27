"use client";

import { useState, useEffect, useCallback } from "react";

export interface VaultCapacityData {
  total_assets: number | string;
  tvl_cap: number | string | null;
  token_symbol?: string;
}

interface VaultCapacityBarProps {
  /** Override the data source URL (defaults to /api/v1/vault/stats) */
  apiUrl?: string;
  /** Refresh interval in milliseconds (default: 60 000) */
  refreshInterval?: number;
}

type CapacityTier = "green" | "yellow" | "red";

function getTier(pct: number): CapacityTier {
  if (pct >= 95) return "red";
  if (pct >= 80) return "yellow";
  return "green";
}

const tierStyles: Record<CapacityTier, string> = {
  green:  "bg-emerald-500",
  yellow: "bg-amber-400",
  red:    "bg-red-500",
};

const tierTextStyles: Record<CapacityTier, string> = {
  green:  "text-emerald-700 dark:text-emerald-400",
  yellow: "text-amber-700 dark:text-amber-400",
  red:    "text-red-700 dark:text-red-400",
};

// Parse decimal token values without subtracting floating-point balances.
function toStroops(value: unknown): bigint | null {
  if (typeof value !== "number" && typeof value !== "string") return null;
  const raw = typeof value === "number" && value > 0 && value < 0.000001
    ? value.toFixed(7) : String(value);
  if (!/^\d+(?:\.\d{1,7})?$/.test(raw) || Number(raw) !== Number(value)) return null;
  const [whole, fraction = ""] = raw.split(".");
  const units = BigInt(whole + fraction.padEnd(7, "0"));
  return typeof value === "number" && units > Number.MAX_SAFE_INTEGER ? null : units;
}

function formatTokens(units: bigint) {
  const fraction = String(units % 10000000n).padStart(7, "0").replace(/0+$/, "");
  return (units / 10000000n).toLocaleString("en-US") + (fraction ? "." + fraction : "");
}

export function VaultCapacityBar({
  apiUrl = "/api/v1/vault/stats",
  refreshInterval = 60_000,
}: VaultCapacityBarProps) {
  const [data, setData] = useState<VaultCapacityData | null>(null);
  const [error, setError] = useState(false);


  const fetchData = useCallback(async () => {
    try {
      const res = await fetch(apiUrl);
      if (!res.ok) throw new Error(`${res.status}`);
      const json = await res.json();
      const stats = json.data ?? json;
      if (stats.stale) throw new Error("Stale capacity");
      setData(stats);
      setError(false);
    } catch {
      setError(true);
    }
  }, [apiUrl]);

  // Initial fetch + polling every refreshInterval ms (matches SWR refreshInterval)
  useEffect(() => {
    void fetchData();
    const id = setInterval(() => { void fetchData(); }, refreshInterval);
    return () => clearInterval(id);
  }, [fetchData, refreshInterval]);

  const unavailable = <p role="status">Vault capacity unavailable</p>;
  if (error) return unavailable;
  if (!data) return <p role="status">Loading vault capacity…</p>;

  const cap = toStroops(data.tvl_cap);
  if (data.tvl_cap === null || cap === 0n) return <p>Vault capacity is uncapped</p>;
  const used = toStroops(data.total_assets);
  if (cap === null || used === null) return unavailable;

  const remaining = used >= cap ? 0n : cap - used;
  const pct = remaining === 0n ? 100 : Number(used * 1000n / cap) / 10;
  const tier = getTier(pct);
  const unit = data.token_symbol || "XLM";
  const summary = remaining === 0n ? "Vault full" : `${pct}% full`;
  const details = `${formatTokens(remaining)} ${unit} remaining of ${formatTokens(cap)} ${unit}`;

  return (
    <section aria-label="Vault capacity" className="min-w-0 rounded-xl border border-zinc-200 p-4 [overflow-wrap:anywhere] dark:border-zinc-700">
      <p className={`mb-2 text-sm font-semibold ${tierTextStyles[tier]}`}>
        Vault capacity · {summary}
      </p>
      <div
        role="progressbar"
        aria-label="Vault capacity used"
        aria-valuenow={pct}
        aria-valuetext={`${summary}. ${details}`}
        className="h-3 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-700"
      >
        <div className={`h-full rounded-full ${tierStyles[tier]}`} style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-2 text-sm tabular-nums">{details}</p>
      <p className="text-xs text-zinc-600 dark:text-zinc-300">Deposited · {formatTokens(used)} {unit}</p>
    </section>
  );
}

export default VaultCapacityBar;
