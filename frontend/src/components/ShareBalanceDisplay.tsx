"use client";

import { AlertTriangle, Info } from "lucide-react";

export interface ShareBalanceDisplayProps {
  shares: string | number;
  sharePrice: string | number;
  sharePriceUpdatedAt?: number;
  tokenSymbol?: string;
  shareSymbol?: string;
  className?: string;
  variant?: "default" | "compact" | "large";
}

const STALE_THRESHOLD_MS = 2 * 60 * 1000;

export function ShareBalanceDisplay({
  shares,
  sharePrice,
  sharePriceUpdatedAt,
  tokenSymbol = "USDC",
  shareSymbol = "aUSDC",
  className = "",
  variant = "default",
}: ShareBalanceDisplayProps) {
  const sharesValue = Number.parseFloat(String(shares));
  const priceValue = Number.parseFloat(String(sharePrice));
  const validShares = Number.isFinite(sharesValue);
  const validPrice = Number.isFinite(priceValue);
  const formattedShares = validShares
    ? sharesValue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 4 })
    : "—";
  const formattedValue = validShares && validPrice
    ? (sharesValue * priceValue).toLocaleString(undefined, {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })
    : "—";
  const stale =
    sharePriceUpdatedAt != null && Date.now() - sharePriceUpdatedAt > STALE_THRESHOLD_MS;
  const sizeClasses = {
    compact: { wrapper: "text-xs gap-1", primary: "text-xs", secondary: "text-[10px]" },
    default: { wrapper: "text-sm gap-1.5", primary: "text-sm", secondary: "text-xs" },
    large: { wrapper: "text-base gap-2", primary: "text-base", secondary: "text-sm" },
  }[variant];

  if (variant === "compact") {
    return (
      <span className={`font-mono tabular-nums ${className}`} data-testid="share-balance-display">
        {formattedShares} {shareSymbol}
      </span>
    );
  }

  return (
    <span
      className={`inline-flex flex-wrap items-baseline ${sizeClasses.wrapper} ${className}`}
      aria-label={`${formattedShares} ${shareSymbol} shares, approximately ${formattedValue} ${tokenSymbol}${stale ? " (price may be stale)" : ""}`}
      data-testid="share-balance-display"
    >
      <span
        className={`font-mono font-semibold text-zinc-900 dark:text-zinc-100 ${sizeClasses.primary}`}
        data-testid="share-balance-shares"
      >
        {formattedShares} {shareSymbol} shares
      </span>
      <span
        className={`flex items-center gap-0.5 text-zinc-500 dark:text-zinc-400 ${sizeClasses.secondary}`}
        data-testid="share-balance-value"
      >
        (≈&nbsp;{formattedValue}&nbsp;{tokenSymbol})
        {stale && (
          <span
            className="ml-1 inline-flex items-center gap-0.5 text-amber-500 dark:text-amber-400"
            title="Share price is more than 2 minutes old"
            role="img"
            aria-label="Stale price"
          >
            <AlertTriangle size={10} aria-hidden="true" />
            <span className="text-[10px] leading-none">stale</span>
          </span>
        )}
        <span className="group relative inline-flex items-center">
          <Info
            size={13}
            className="ml-1 shrink-0 cursor-help text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300"
            aria-label="Share conversion formula"
          />
          <span
            role="tooltip"
            className="pointer-events-none absolute bottom-full left-1/2 z-50 mb-2 w-64 -translate-x-1/2 rounded-lg bg-zinc-900 px-3 py-2.5 text-xs text-zinc-100 opacity-0 shadow-lg transition-opacity group-hover:opacity-100 dark:bg-zinc-100 dark:text-zinc-900"
          >
            Shares × share price = {tokenSymbol} value. 1 {shareSymbol} ={" "}
            {validPrice ? priceValue.toFixed(4) : "—"} {tokenSymbol}
            {stale && <span className="mt-1 block">Share price may be outdated.</span>}
          </span>
        </span>
      </span>
    </span>
  );
}

export default ShareBalanceDisplay;
