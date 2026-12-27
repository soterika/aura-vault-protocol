"use client";

import { useState, useCallback, useId, useEffect } from "react";
import { X } from "lucide-react";
import AmountSlider from "./AmountSlider";
import {
  calculateDepositShares,
  calculateWithdrawAssets,
  calculateMaxBalance,
} from "../utils/shareCalculation";

type ModalMode = "deposit" | "withdraw";

interface DepositWithdrawModalProps {
  mode: ModalMode;
  /** Available balance in token units */
  available: number;
  /** Token symbol */
  symbol?: string;
  /** Total vault shares for share/asset preview */
  totalShares?: number;
  /** Total vault assets for share/asset preview */
  totalAssets?: number;
  /** Gas reserve subtracted when clicking Max (defaults to 0.01 on deposit, 0 on withdraw) */
  gasReserve?: number;
  onClose: () => void;
  onSubmit: (amount: number) => void;
}

export default function DepositWithdrawModal({
  mode,
  available,
  symbol = "USDC",
  totalShares = 1,
  totalAssets = 1,
  gasReserve,
  onClose,
  onSubmit,
}: DepositWithdrawModalProps) {
  const inputId = useId();
  const hintId = useId();
  const errorId = useId();
  const [amount, setAmount] = useState(0);
  const [inputValue, setInputValue] = useState("");
  const [debouncedPreview, setDebouncedPreview] = useState(0);

  const effectiveGasReserve = gasReserve ?? (mode === "deposit" ? 0.01 : 0);

  // Debounce share/asset preview calculation by 300ms on every keystroke/change
  useEffect(() => {
    const timer = setTimeout(() => {
      const preview =
        mode === "deposit"
          ? calculateDepositShares(amount, totalShares, totalAssets)
          : calculateWithdrawAssets(amount, totalShares, totalAssets);
      setDebouncedPreview(preview);
    }, 300);

    return () => clearTimeout(timer);
  }, [amount, mode, totalShares, totalAssets]);

  const isZeroShareDust = amount > 0 && debouncedPreview === 0;

  // Sync text input → slider
  const handleInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const raw = e.target.value;
      setInputValue(raw);
      const parsed = parseFloat(raw);
      if (!isNaN(parsed) && parsed >= 0) {
        setAmount(Math.min(Math.floor(parsed), available));
      } else {
        setAmount(0);
      }
    },
    [available]
  );

  // Sync slider → text input
  const handleSliderChange = useCallback((val: number) => {
    setAmount(val);
    setInputValue(val === 0 ? "" : String(val));
  }, []);

  const handleMaxClick = useCallback(() => {
    const maxVal = calculateMaxBalance(available, effectiveGasReserve);
    setAmount(maxVal);
    setInputValue(maxVal === 0 ? "" : String(maxVal));
  }, [available, effectiveGasReserve]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (amount > 0 && !isZeroShareDust) onSubmit(amount);
  };

  const title = mode === "deposit" ? "Deposit" : "Withdraw";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="dw-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm px-4"
    >
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-zinc-900 shadow-2xl p-6">
        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <h2 id="dw-modal-title" className="text-lg font-semibold">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors focus:outline-none focus:ring-2 focus:ring-indigo-500"
            aria-label="Close modal"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-5">
          {/* Text input */}
          <div>
            <label
              htmlFor={inputId}
              className="text-sm font-medium mb-1.5 block"
            >
              Amount ({symbol})
            </label>
            <div className="relative flex items-center gap-2">
              <div className="relative flex-1">
                <input
                  id={inputId}
                  type="number"
                  min={0}
                  max={available}
                  step="any"
                  value={inputValue}
                  onChange={handleInputChange}
                  placeholder={`0 – ${available.toLocaleString()}`}
                  className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent px-3 py-2.5 pr-16 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  aria-invalid={isZeroShareDust}
                  aria-describedby={isZeroShareDust ? `${hintId} ${errorId}` : hintId}
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-zinc-400 pointer-events-none">
                  {symbol}
                </span>
              </div>
              <button
                type="button"
                onClick={handleMaxClick}
                className="rounded-lg border border-zinc-200 dark:border-zinc-700 px-3 py-2.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors focus:outline-none focus:ring-2 focus:ring-indigo-500"
                aria-label={`Use maximum available ${symbol} balance`}
              >
                Max
              </button>
            </div>
            <p
              id={hintId}
              className="mt-1 text-xs text-zinc-400"
            >
              Available: {available.toLocaleString()} {symbol}
            </p>
            {amount > 0 && (
              <p
                aria-live="polite"
                className="mt-1 text-xs text-zinc-500 dark:text-zinc-300"
              >
                {mode === "deposit"
                  ? `Estimated shares: ${debouncedPreview.toLocaleString()}`
                  : `Estimated assets: ${debouncedPreview.toLocaleString()} ${symbol}`}
              </p>
            )}
            {isZeroShareDust && (
              <p
                id={errorId}
                role="alert"
                className="mt-1 text-xs font-medium text-red-600 dark:text-red-400"
              >
                Amount is too small and rounds to 0{" "}
                {mode === "deposit" ? "shares" : symbol}. Increase the amount to continue.
              </p>
            )}
          </div>

          {/* Slider — synced with text input */}
          <AmountSlider
            available={available}
            value={amount}
            onChange={handleSliderChange}
            symbol={symbol}
          />

          <button
            type="submit"
            disabled={amount <= 0 || isZeroShareDust}
            className="w-full rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-40 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            {title}
            {amount > 0 ? ` ${amount.toLocaleString()} ${symbol}` : ""}
          </button>
        </form>
      </div>
    </div>
  );
}
