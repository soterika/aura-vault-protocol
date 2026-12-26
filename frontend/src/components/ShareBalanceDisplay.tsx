"use client";

import { AlertTriangle, Info } from "lucide-react";

export interface ShareBalanceDisplayProps {
  /** Number of vault shares held. */
  shares: string | number;
  /** Current share price in underlying token units. */
  sharePrice: string | number;
  /** Time (in milliseconds) when the share price was last updated. */
  sharePriceUpdatedAt?: number;
  /** Underlying token symbol. */
  tokenSymbol?: string;
  /** Vault share symbol. */
  shareSymbol?: string;
  /** Additional wrapper classes. */
  className?: string;
  /** Visual density. */
  variant?: "default" | "compact" | "large" | "full";
}

const STALE_THRESHOLD_MS = 2 * 60 * 1000;

function formatAmount(value: number): string {
  return value.toLocaleString(undefined, { maximumFractionDigits: 4 });
}

function ConversionTooltip({
  tokenSymbol,
  shareSymbol,
  sharePrice,
  stale,
}: {
  tokenSymbol: string;
  shareSymbol: string;
  sharePrice: string;
  stale: boolean;
}) {
  return (
    <span className="group relative inline-flex items-center">
      <Info
        size={13}
        className="ml-1 shrink-0 cursor-help text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300"
        aria-label="Share conversion formula"
      />
      <span
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-1/2 z-50 mb-2 w-64 -translate-x-1/2 rounded-lg bg-zinc-900 px-3 py-2.5 text-xs text-zinc-100 opacity-0 shadow-lg transition-opacity duration-150 group-hover:opacity-100 dark:bg-zinc-100 dark:text-zinc-900"
      >
        <span className="mb-1 block font-semibold">Conversion Formula</span>
        <span className="mb-1 block font-mono">
          shares × share price = {tokenSymbol} value
        </span>
        <span className="block text-zinc-300 dark:text-zinc-600">
          1 {shareSymbol} = {sharePrice} {tokenSymbol}
        </span>
        {stale && (
          <span className="mt-1.5 block text-amber-300 dark:text-amber-600">
            Share price may be outdated (over 2 minutes old).
          </span>
        )}
      </span>
    </span>
  );
}

export function ShareBalanceDisplay({
  shares,
  sharePrice,
  sharePriceUpdatedAt,
  tokenSymbol = "USDC",
  shareSymbol = "aUSDC",
  className = "",
  variant = "default",
}: ShareBalanceDisplayProps) {
  const sharesNumber = Number.parseFloat(String(shares));
  const priceNumber = Number.parseFloat(String(sharePrice));
  const sharesValid = Number.isFinite(sharesNumber);
  const priceValid = Number.isFinite(priceNumber);
  const equivalentValue =
    sharesValid && priceValid ? sharesNumber * priceNumber : null;
  const formattedShares = sharesValid ? formatAmount(sharesNumber) : "—";
  const formattedValue =
    equivalentValue === null
      ? "—"
      : equivalentValue.toLocaleString(undefined, { maximumFractionDigits: 2 });
  const stale =
    sharePriceUpdatedAt !== undefined &&
    Date.now() - sharePriceUpdatedAt > STALE_THRESHOLD_MS;
  const fontClasses = {
    compact: { primary: "text-xs", secondary: "text-[10px]" },
    default: { primary: "text-sm", secondary: "text-xs" },
    large: { primary: "text-base", secondary: "text-sm" },
  }[variant === "full" ? "default" : variant];
  const ariaLabel = `${formattedShares} ${shareSymbol} shares, approximately ${formattedValue} ${tokenSymbol}${stale ? " (price may be stale)" : ""}`;

  if (variant === "compact") {
    return (
      <span
        className={`font-mono tabular-nums ${className}`}
        aria-label={ariaLabel}
        data-testid="share-balance-display"
      >
        {formattedShares}
      </span>
    );
  }

  return (
    <span
      className={`inline-flex flex-wrap items-baseline gap-1.5 ${className}`}
      aria-label={ariaLabel}
      data-testid="share-balance-display"
    >
      <span
        className={`font-mono font-semibold text-zinc-900 dark:text-zinc-100 ${fontClasses.primary}`}
        data-testid="share-balance-shares"
      >
        {formattedShares} {shareSymbol} shares
      </span>
      <span
        className={`flex items-center gap-0.5 text-zinc-500 dark:text-zinc-400 ${fontClasses.secondary}`}
        data-testid="share-balance-value"
      >
        (≈ {formattedValue} {tokenSymbol}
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
        <ConversionTooltip
          tokenSymbol={tokenSymbol}
          shareSymbol={shareSymbol}
          sharePrice={priceValid ? priceNumber.toFixed(4) : "—"}
          stale={stale}
        />
        )
      </span>
    </span>
  );
}

export default ShareBalanceDisplay;
