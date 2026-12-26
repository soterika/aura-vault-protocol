"use client";

import { resolveNetwork, stellarExpertTxUrl } from "@/lib/explorerLinks";

/**
 * TransactionModal — Issue #259: Mobile-optimised deposit/withdraw flows
 *
 * Responsive behaviour:
 *   - Mobile (< sm):  full-screen bottom sheet, slides up from bottom,
 *                     swipe-down gesture to dismiss
 *   - Desktop (≥ sm): centred modal overlay (existing behaviour)
 * Accessibility:
 *   - All interactive targets ≥ 44 × 44 px (WCAG 2.5.5)
 *   - amount input uses inputmode="decimal" → numeric keyboard on mobile
 *   - role="dialog" + aria-modal + aria-labelledby
 *   - Escape key closes on desktop; swipe-down closes on mobile
 *   - Focus trapped inside the sheet/modal while open
 *   - Body scroll locked while open
 * No horizontal overflow at 375 px viewport.
 */
import { getStoredReferralCode, clearReferralCode } from "@/lib/referral";
import PreSignBreakdown from "./PreSignBreakdown";
import { ExplorerMenu } from "./ExplorerMenu";
import { useToast } from "./toast";
import { getHumanReadableError } from "@/lib/errorMessages";

import {
  useState,
  useEffect,
  useRef,
  useCallback,
  type TouchEvent,
} from "react";
import { AlertCircle, CheckCircle, XCircle, GripHorizontal } from "lucide-react";
import AddressPickerInput from "./AddressPickerInput";
// ─── Types ────────────────────────────────────────────────────────────────────
type TxType = "deposit" | "withdraw" | "harvest";
type Step = 1 | 2 | 3;
type TxStatus = "idle" | "pending" | "success" | "error";

interface Props {
  type:               TxType;
  balance:            string;
  /** Optional: current share price, used for display */
  sharePrice?:        string;
  /** Optional: timestamp of last share price update */
  sharePriceUpdatedAt?: number;
  /** Issue #262: pre-fill the amount input from a deep-link query param. */
  initialAmount?:       string;
  onClose:              (outcome?: "success" | "error") => void;
}
function Spinner() {
  return (
    <svg
      className="animate-spin h-5 w-5 text-current"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <circle
        className="opacity-25"
        cx="12" cy="12" r="10"
        stroke="currentColor" strokeWidth="4"
      />
      <path
        className="opacity-75"
        fill="currentColor"
        d="M4 12a8 8 0 018-8v8H4z"
      />
    </svg>
  );
}

// ─── Component ────────────────────────────────────────────────────────────────
export default function TransactionModal({
  type,
  balance,
  sharePrice = "1.0",
  initialAmount,
  onClose,
}: Props) {
  const [step,         setStep]         = useState<Step>(1);
  const [amount,       setAmount]       = useState(initialAmount ?? "");
  const [recipient,    setRecipient]    = useState("");
  const [recipientErr, setRecipientErr] = useState<string | null>(null);
  const [amountError,  setAmountError]  = useState("");
  const [status,       setStatus]       = useState<TxStatus>("idle");
  const [txHash,       setTxHash]       = useState("");
  const [txError,      setTxError]      = useState("");
  const [retryCount,   setRetryCount]   = useState(0);
  // Controls CSS exit animation before unmounting
  const [closing,      setClosing]      = useState(false);
  const inputRef      = useRef<HTMLInputElement>(null);
  const sheetRef      = useRef<HTMLDivElement>(null);
  const { info, txSuccess, error: toastError } = useToast();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const titleId       = useRef(`tx-modal-title-${Math.random().toString(36).slice(2)}`);
  // ── Touch / swipe-down state ─────────────────────────────────────────────
  const touchStartY   = useRef<number | null>(null);
  const touchCurrentY = useRef<number | null>(null);
  const SWIPE_THRESHOLD = 80; // px downward to trigger dismiss
  // ── Body-scroll lock ─────────────────────────────────────────────────────
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, []);
  // ── Close with exit animation ─────────────────────────────────────────────
  const triggerClose = useCallback((outcome?: "success" | "error") => {
    setClosing(true);
    setTimeout(() => onClose(outcome), 320);
  }, [onClose]);

  useEffect(() => {
    const opener = document.activeElement;
    return () => { if (opener instanceof HTMLElement) opener.focus(); };
  }, []);

  useEffect(() => {
    if (step === 1) inputRef.current?.focus();
    else headingRef.current?.focus();
  }, [step]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        triggerClose();
        return;
      }
      if (e.key === "Tab") {
        if (!sheetRef.current) return;
        const focusableSelector =
          'button:not([disabled]):not([aria-hidden="true"]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
        const focusables = Array.from(
          sheetRef.current.querySelectorAll<HTMLElement>(focusableSelector)
        ).filter((el) => el.offsetParent !== null || el === document.activeElement);
        if (focusables.length === 0) {
          e.preventDefault();
          return;
        }
        const firstEl = focusables[0];
        const lastEl = focusables[focusables.length - 1];
        if (e.shiftKey) {
          if (document.activeElement === firstEl || !sheetRef.current.contains(document.activeElement)) {
            e.preventDefault();
            lastEl.focus();
          }
        } else {
          if (document.activeElement === lastEl) {
            e.preventDefault();
            firstEl.focus();
          }
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [triggerClose]);
  // ── Swipe handlers ────────────────────────────────────────────────────────
  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    touchStartY.current   = e.touches[0]?.clientY ?? null;
    touchCurrentY.current = touchStartY.current;
  };
  const handleTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    touchCurrentY.current = e.touches[0]?.clientY ?? null;
    const delta = (touchCurrentY.current ?? 0) - (touchStartY.current ?? 0);
    if (delta > 0 && sheetRef.current) {
      // Translate the sheet down as the finger drags — visual feedback
      sheetRef.current.style.transform = `translateY(${delta}px)`;
      sheetRef.current.style.transition = "none";
    }
  };
  const handleTouchEnd = () => {
    if (sheetRef.current) {
      sheetRef.current.style.transform = "";
      sheetRef.current.style.transition = "";
    }
    const delta = (touchCurrentY.current ?? 0) - (touchStartY.current ?? 0);
    if (delta >= SWIPE_THRESHOLD) triggerClose();
    touchStartY.current   = null;
    touchCurrentY.current = null;
  };

  function validateAmount(): boolean {
    const n = parseFloat(amount);
    if (!amount || isNaN(n) || n <= 0) {
      setAmountError("Enter an amount greater than 0");
      return false;
    }
    if (n > parseFloat(balance)) {
      setAmountError("Amount exceeds your balance");
      return false;
    }
    setAmountError("");
    return true;
  }

  function validateRecipient(): boolean {
    // Only required for withdrawals
    if (type !== "withdraw") return true;
    if (!recipient.trim()) {
      setRecipientErr("Recipient address is required");
      return false;
    }
    // Basic Stellar address length / prefix check (StrKey validated in AddressPickerInput)
    if (!/^G[A-Z2-7]{55}$/.test(recipient.trim())) {
      setRecipientErr("Not a valid Stellar address");
      return false;
    }
    setRecipientErr(null);
    return true;
  }

  // ── Step navigation ───────────────────────────────────────────────────────
  async function handleNext() {
    if (step === 1 && validateAmount() && validateRecipient()) {
      setStep(2);
    } else if (step === 2) {
      setStep(3);
      await handleSubmit();
    }
  }

  // ── Submit ────────────────────────────────────────────────────────────────
  async function handleSubmit() {
    setStatus("pending");
    setTxError("");
    // Toast: transaction submitted
    info(`${label} submitted`, "Waiting for wallet confirmation…");
    try {
      // Attach the referral code (if any) as metadata on deposit transactions.
      // The backend uses this to credit the referrer and register the referral.
      const referralCode =
        type === "deposit" ? getStoredReferralCode() : null;

      const payload: Record<string, unknown> = { type, amount };
      if (type === "withdraw") payload.recipient = recipient.trim();
      if (referralCode) {
        payload.referralCode = referralCode;
      }

      const res = await fetch("/api/vault/transactions/submit", {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error((data as { error?: string }).error ?? "Transaction failed");
      if (!data.hash) throw new Error("Missing transaction hash");
      if (referralCode) clearReferralCode();
      setStatus("success");
      setRetryCount(0);
      const hash: string = data.hash;
      setTxHash(hash);
      // Toast: transaction confirmed — includes "View on Explorer" link
      const explorerUrl = stellarExpertTxUrl(hash, resolveNetwork());
      txSuccess(`${label} confirmed!`, explorerUrl, `Amount: ${amount} ${type === "withdraw" ? "AVS" : "XLM"}`);
    } catch (err: unknown) {
      const errorMsg = (err instanceof Error ? err.message : "Transaction failed") ?? "Transaction failed";
      setTxError(errorMsg);
      setStatus("error");
      // Toast: transaction failed — error variant persists until dismissed
      toastError(`${label} failed`, getHumanReadableError(errorMsg));
    }
  }

  function handleRetry() {
    setStatus("idle");
    setRetryCount((c) => c + 1);
    void handleSubmit();
  }
  const labelMap: Record<TxType, string> = {
    deposit: "Deposit",
    withdraw: "Withdraw",
    harvest: "Harvest",
  };
  const label = labelMap[type] ?? "Deposit";
  const balanceNum = parseFloat(balance);

  // ── Shared button class — ensures ≥ 44 px touch target (WCAG 2.5.5) ──────
  const btnPrimary =
    "flex w-full items-center justify-center rounded-xl bg-zinc-900 px-4 py-3.5 text-sm font-semibold text-white " +
    "min-h-[44px] hover:bg-zinc-700 active:scale-[0.98] transition-all " +
    "disabled:opacity-50 disabled:cursor-not-allowed " +
    "dark:bg-zinc-100 dark:text-black dark:hover:bg-zinc-300";

  const btnSecondary =
    "flex w-full items-center justify-center rounded-xl border border-zinc-300 px-4 py-3.5 text-sm font-semibold " +
    "min-h-[44px] hover:bg-zinc-50 active:scale-[0.98] transition-all " +
    "dark:border-zinc-600 dark:hover:bg-zinc-800";

  const btnClose =
    "absolute right-4 top-4 flex items-center justify-center rounded-xl text-zinc-400 " +
    "min-h-[44px] min-w-[44px] hover:bg-zinc-100 hover:text-zinc-700 transition-colors " +
    "dark:hover:bg-zinc-800 dark:hover:text-zinc-200";

  // ─── Render ───────────────────────────────────────────────────────────────
  return (
    /*
     * Backdrop — full-screen overlay.
     * On mobile the sheet sits at the bottom; on sm+ it centres the panel.
     */
    <div
      className={`fixed inset-0 z-50 bg-black/50 backdrop-blur-sm
        ${closing ? "animate-fade-out" : "animate-modal-backdrop"}
        /* mobile: align sheet to bottom; desktop: centre panel */
        flex items-end sm:items-center justify-center`}
      role="presentation"
      onClick={() => triggerClose()}
    >
      {/*
       * Sheet / Modal panel.
       * Mobile:  full-width, rounded top corners, max-height 92 dvh, slides up
       * Desktop: max-w-md, rounded all corners, centred
       */}
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId.current}
        data-cy="tx-modal"
        onClick={(e) => e.stopPropagation()}
        /* swipe-down to dismiss on mobile */
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        className={`
          relative w-full bg-white dark:bg-zinc-900 shadow-2xl
          flex flex-col overflow-hidden
          will-change-transform
          /* mobile: bottom sheet shape + max height */
          rounded-t-2xl max-h-[92dvh]
          /* desktop: centred modal shape */
          sm:rounded-2xl sm:max-w-md sm:max-h-[90vh] sm:mx-4
          /* entry / exit animations */
          ${closing
            ? "animate-sheet-out sm:animate-fade-out"
            : "animate-sheet-in  sm:animate-modal-content"}
        `}
      >
        {/* ── Drag handle (mobile only) ── */}
        <div
          className="flex justify-center pt-3 pb-1 sm:hidden"
          aria-hidden="true"
        >
          <GripHorizontal
            size={24}
            className="text-zinc-300 dark:text-zinc-600"
          />
        </div>

        {/* ── Header ── */}
        <div className="relative flex items-center px-5 pt-3 pb-4 sm:pt-5">
          <h2
            id={titleId.current}
            ref={headingRef}
            tabIndex={-1}
            className="text-lg font-semibold text-zinc-900 dark:text-zinc-50"
          >
            {label}
          </h2>

          <button
            data-cy="modal-close"
            onClick={() => triggerClose()}
            className={btnClose}
            aria-label="Close"
          >
            ✕
          </button>
        </div>

        {/* ── Step indicator ── */}
        <div className="flex gap-1.5 px-5 pb-4" aria-hidden="true">
          {([1, 2, 3] as Step[]).map((s) => (
            <div
              key={s}
              className={`h-1.5 flex-1 rounded-full transition-colors duration-300 ${
                s <= step
                  ? "bg-zinc-900 dark:bg-zinc-100"
                  : "bg-zinc-200 dark:bg-zinc-700"
              }`}
            />
          ))}
        </div>

        {/* ── Scrollable body ── */}
        <div className="flex-1 overflow-y-auto overscroll-contain px-5 pb-6">

          {/* ──────────── Step 1: Amount Input ──────────── */}
          {step === 1 && (
            <div data-cy="modal-step-1" className="flex flex-col gap-4">
              <p className="text-sm text-zinc-500">
                Available:{" "}
                <span className="font-mono font-semibold text-zinc-800 dark:text-zinc-200">
                  {balance}
                </span>
              </p>

              {/* Issue #258: recipient address picker for withdrawals */}
              {type === "withdraw" && (
                <AddressPickerInput
                  value={recipient}
                  onChange={(addr) => { setRecipient(addr); setRecipientErr(null); }}
                  label="Recipient address"
                  error={recipientErr}
                />
              )}

              {/*
               * inputmode="decimal"  → numeric keyboard with decimal on iOS/Android
               * type="text"          → avoids browser spinners and step rounding
               * pattern="[0-9]*"     → additional hint for numeric keyboard on older Android
               */}
              <input
                ref={inputRef}
                data-cy="modal-amount-input"
                id="tx-amount"
                type="text"
                inputMode="decimal"
                pattern="[0-9]*\.?[0-9]*"
                autoComplete="off"
                placeholder="0.00"
                value={amount}
                onChange={(e) => {
                  // Allow only valid decimal input
                  const val = e.target.value;
                  if (val === "" || /^\d*\.?\d*$/.test(val)) {
                    setAmount(val);
                    setAmountError("");
                  }
                }}
                aria-label="Amount"
                aria-describedby={amountError ? "amount-error" : undefined}
                aria-invalid={!!amountError}
                /* min-h-[44px] ensures touch target even with large text */
                className="w-full min-h-[44px] rounded-xl border border-zinc-300 px-4 py-3
                  font-mono text-xl focus:outline-none focus:ring-2 focus:ring-zinc-900
                  dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-100
                  dark:focus:ring-zinc-100"
              />

              {/* Quick-percentage buttons — min-h-[44px] for WCAG 2.5.5 */}
              <div className="grid grid-cols-4 gap-2">
                {([25, 50, 75, 100] as const).map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => {
                      const amt = (balanceNum * pct) / 100;
                      setAmount(amt.toFixed(2));
                      setAmountError("");
                    }}
                    className="min-h-[44px] rounded-xl bg-zinc-100 px-2 text-sm font-medium
                      hover:bg-zinc-200 active:scale-[0.97] transition-all
                      dark:bg-zinc-800 dark:hover:bg-zinc-700"
                  >
                    {pct}%
                  </button>
                ))}
              </div>
              {amountError && (
                <p
                  id="amount-error"
                  data-cy="modal-amount-error"
                  role="alert"
                  className="flex items-center gap-2 text-sm text-red-600 dark:text-red-400"
                >
                  <AlertCircle size={16} aria-hidden="true" />
                  {amountError}
                </p>
              )}
              <button
                data-cy="modal-next-btn"
                type="button"
                onClick={() => void handleNext()}
                className={btnPrimary}
              >
                Next
              </button>
            </div>
          )}
          {/* ──────────── Step 2: Review ──────────── */}
          {step === 2 && (
            <div data-cy="modal-step-2">
              <PreSignBreakdown
                type={type}
                amount={amount}
                sharePrice={sharePrice}
                destination={type === "withdraw" ? recipient.trim() : undefined}
                onCancel={() => setStep(1)}
                onProceed={handleNext}
              />
            </div>
          )}
          {step === 3 && (
            <div
              data-cy="modal-step-3"
              className="flex flex-col items-center gap-5 py-4 text-center"
            >
              {status === "pending" && (
                <>
                  <Spinner />
                  <p className="text-sm text-zinc-500">Confirming in wallet…</p>
                </>
              )}
              {status === "success" && (
                <div data-cy="modal-success" className="flex flex-col items-center gap-4 w-full">
                  <CheckCircle
                    size={52}
                    className="animate-success-check text-emerald-600 dark:text-emerald-400"
                    aria-hidden="true"
                  />
                  <p className="font-semibold text-zinc-900 dark:text-zinc-50 text-lg">
                    {label} successful!
                  </p>
                  <p className="text-xs text-zinc-500">
                    Tx:{" "}
                    <ExplorerMenu value={txHash} type="tx" />
                  </p>
                  <button type="button" onClick={() => triggerClose("success")} className={btnPrimary}>
                    Done
                  </button>
                </div>
              )}

              {status === "error" && (
                <div data-cy="modal-error" className="flex flex-col items-center gap-4 w-full">
                  <XCircle
                    size={52}
                    className="text-red-600 dark:text-red-400"
                    aria-hidden="true"
                  />
                  <p className="text-sm text-red-600 dark:text-red-400">
                    {txError || "Transaction failed"}
                  </p>
                  {retryCount < 3 && (
                    <button
                      data-cy="modal-retry-btn"
                      type="button"
                      onClick={handleRetry}
                      className={btnPrimary}
                    >
                      Retry {retryCount > 0 && `(${retryCount}/3)`}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className={btnSecondary}
                  >
                    Start Over
                  </button>
                </div>
              )}
            </div>
          )}

        </div>{/* end scrollable body */}
      </div>{/* end sheet/modal */}
    </div>   /* end backdrop */
  );
}
