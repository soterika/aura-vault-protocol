"use client";

import { useCallback, useEffect, useRef, useState, type TouchEvent } from "react";
import { AlertCircle, CheckCircle, XCircle } from "lucide-react";
import { resolveNetwork, stellarExpertTxUrl } from "@/lib/explorerLinks";
import { getStoredReferralCode, clearReferralCode } from "@/lib/referral";
import { getHumanReadableError } from "@/lib/errorMessages";
import AddressPickerInput from "./AddressPickerInput";
import { ExplorerMenu } from "./ExplorerMenu";
import PreSignBreakdown from "./PreSignBreakdown";
import { useToast } from "./toast";

type TxType = "deposit" | "withdraw" | "harvest";
type Step = 1 | 2 | 3;
type TxStatus = "idle" | "pending" | "success" | "error";

interface Props {
  type: TxType;
  balance: string;
  sharePrice?: string;
  sharePriceUpdatedAt?: number;
  initialAmount?: string;
  onClose: (outcome?: "success" | "error") => void;
}

interface GasEstimate {
  baseFee: string;
  priorityFee: string;
  totalGas: string;
}

export default function TransactionModal({
  type,
  balance,
  sharePrice = "1.0",
  sharePriceUpdatedAt,
  initialAmount,
  onClose,
}: Props) {
  const { info, txSuccess, error: toastError } = useToast();
  const [step, setStep] = useState<Step>(1);
  const [amount, setAmount] = useState(initialAmount ?? "");
  const [recipient, setRecipient] = useState("");
  const [recipientErr, setRecipientErr] = useState<string | null>(null);
  const [amountError, setAmountError] = useState("");
  const [status, setStatus] = useState<TxStatus>("idle");
  const [txHash, setTxHash] = useState("");
  const [txError, setTxError] = useState("");
  const [gasEstimate, setGasEstimate] = useState<GasEstimate | null>(null);
  const [gasLoading, setGasLoading] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [closing, setClosing] = useState(false);
  const modalRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const touchStartY = useRef<number | null>(null);
  const returnFocusTo = useRef<HTMLElement | null>(null);
  const closingRef = useRef(false);
  const onCloseRef = useRef(onClose);
  const titleId = useRef(`tx-modal-title-${Math.random().toString(36).slice(2)}`);

  onCloseRef.current = onClose;

  const close = useCallback((outcome?: "success" | "error") => {
    if (closingRef.current) return;
    closingRef.current = true;
    setClosing(true);
    window.setTimeout(() => onCloseRef.current(outcome), 320);
  }, []);
  const closeRef = useRef(close);
  closeRef.current = close;

  const label = type === "deposit" ? "Deposit" : type === "withdraw" ? "Withdraw" : "Harvest";
  const balanceNum = Number.parseFloat(balance) || 0;
  const amountNum = Number.parseFloat(amount) || 0;
  const totalWithGas = amountNum + Number.parseFloat(gasEstimate?.totalGas ?? "0");

  useEffect(() => {
    const activeElement = document.activeElement;
    returnFocusTo.current = activeElement instanceof HTMLElement ? activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const timer = window.setTimeout(() => (inputRef.current ?? headingRef.current)?.focus(), 50);
    const keyHandler = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeRef.current();
      if (event.key !== "Tab" || !modalRef.current) return;
      const items = Array.from(modalRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'
      ));
      if (!items.length) return;
      if (event.shiftKey && document.activeElement === items[0]) {
        event.preventDefault();
        items[items.length - 1]?.focus();
      } else if (!event.shiftKey && document.activeElement === items[items.length - 1]) {
        event.preventDefault();
        items[0]?.focus();
      }
    };
    document.addEventListener("keydown", keyHandler);
    return () => {
      window.clearTimeout(timer);
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", keyHandler);
      returnFocusTo.current?.focus();
    };
  }, []);

  function handleTouchStart(event: TouchEvent<HTMLDivElement>) {
    const scrollArea = (event.target as HTMLElement).closest<HTMLElement>("[data-modal-scroll]");
    if (scrollArea && scrollArea.scrollTop > 0) {
      touchStartY.current = null;
      return;
    }
    touchStartY.current = event.touches[0]?.clientY ?? null;
  }

  function handleTouchMove(event: TouchEvent<HTMLDivElement>) {
    const startY = touchStartY.current;
    const currentY = event.touches[0]?.clientY;
    if (startY == null || currentY == null || currentY <= startY || !modalRef.current) return;
    modalRef.current.style.transform = `translateY(${currentY - startY}px)`;
    modalRef.current.style.transition = "none";
  }

  function handleTouchEnd(event: TouchEvent<HTMLDivElement>) {
    const startY = touchStartY.current;
    const endY = event.changedTouches[0]?.clientY;
    touchStartY.current = null;
    if (modalRef.current) {
      modalRef.current.style.transform = "";
      modalRef.current.style.transition = "";
    }
    if (startY != null && endY != null && endY - startY >= 80) close();
  }

  async function estimateGas(): Promise<void> {
    setGasLoading(true);
    try {
      const response = await fetch("/api/vault/estimate-gas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type, amount }),
      });
      const data = response.ok ? await response.json() : {};
      setGasEstimate({
        baseFee: data.baseFee ?? "0.001",
        priorityFee: data.priorityFee ?? "0.0005",
        totalGas: data.totalGas ?? "0.0015",
      });
    } catch {
      setGasEstimate({ baseFee: "0.001", priorityFee: "0.0005", totalGas: "0.0015" });
    } finally {
      setGasLoading(false);
    }
  }

  function validate(): boolean {
    if (!amount || !Number.isFinite(Number(amount)) || Number(amount) <= 0) {
      setAmountError("Enter an amount greater than 0");
      return false;
    }
    if (Number(amount) > balanceNum) {
      setAmountError("Amount exceeds your balance");
      return false;
    }
    setAmountError("");
    if (type === "withdraw" && !/^G[A-Z2-7]{55}$/.test(recipient.trim())) {
      setRecipientErr(recipient.trim() ? "Not a valid Stellar address" : "Recipient address is required");
      return false;
    }
    setRecipientErr(null);
    return true;
  }

  async function submit(retrying = false): Promise<void> {
    setStatus("pending");
    setTxError("");
    if (!retrying) info(`${label} submitted`, "Waiting for wallet confirmation…");
    const referralCode = type === "deposit" ? getStoredReferralCode() : null;
    try {
      const payload: Record<string, unknown> = { type, amount };
      if (referralCode) payload.referralCode = referralCode;
      if (type === "withdraw" && recipient) payload.recipient = recipient;
      const response = await fetch("/api/vault/transactions/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Transaction failed");
      const hash = data.hash ?? `tx-${Date.now()}`;
      setTxHash(hash);
      setStatus("success");
      setRetryCount(0);
      if (referralCode) clearReferralCode();
      txSuccess(`${label} confirmed!`, stellarExpertTxUrl(hash, resolveNetwork()), `Amount: ${amount} XLM`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Transaction failed";
      setTxError(message);
      setStatus("error");
      if (retrying) setRetryCount((count) => count + 1);
      toastError(`${label} failed`, getHumanReadableError(message));
    }
  }

  async function next(): Promise<void> {
    if (step === 1 && validate()) {
      await estimateGas();
      setStep(2);
    } else if (step === 2) {
      setStep(3);
      await submit();
    }
  }

  const primary = "min-h-[44px] rounded-xl bg-zinc-900 px-4 py-3 text-sm font-semibold text-white hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-zinc-100 dark:text-black";
  const secondary = "min-h-[44px] rounded-xl border border-zinc-300 px-4 py-3 text-sm font-semibold dark:border-zinc-600";

  return (
    <div className={`fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center ${closing ? "animate-fade-out" : "animate-modal-backdrop"}`} onClick={() => close()}>
      <div ref={modalRef} role="dialog" aria-modal="true" aria-labelledby={titleId.current} data-cy="tx-modal" onClick={(event) => event.stopPropagation()} onTouchStart={handleTouchStart} onTouchMove={handleTouchMove} onTouchEnd={handleTouchEnd} className={`relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl dark:bg-zinc-900 sm:mx-4 sm:max-w-md sm:rounded-2xl ${closing ? "animate-sheet-out" : "animate-sheet-in"}`}>
        <div className="flex items-center justify-between px-5 py-4">
          <h2 id={titleId.current} ref={headingRef} tabIndex={-1} className="text-lg font-semibold">{label}</h2>
          <button data-cy="modal-close" type="button" aria-label="Close" className={secondary} onClick={() => close()}>✕</button>
        </div>
        <div className="flex gap-1.5 px-5 pb-4" aria-hidden="true">{([1, 2, 3] as Step[]).map((item) => <span key={item} className={`h-1.5 flex-1 rounded-full ${item <= step ? "bg-zinc-900 dark:bg-zinc-100" : "bg-zinc-200 dark:bg-zinc-700"}`} />)}</div>
        <div data-modal-scroll className="flex-1 overflow-y-auto px-5 pb-6">
          {step === 1 && <div data-cy="modal-step-1" className="flex flex-col gap-4">
            <p className="text-sm text-zinc-500">Available: <span className="font-mono font-semibold">{balance}</span></p>
            {type === "withdraw" && <AddressPickerInput value={recipient} onChange={(value) => { setRecipient(value); setRecipientErr(null); }} label="Recipient address" error={recipientErr} />}
            <input ref={inputRef} data-cy="modal-amount-input" type="text" inputMode="decimal" autoComplete="off" placeholder="0.00" value={amount} aria-label="Amount" aria-invalid={!!amountError} onChange={(event) => { const value = event.target.value; if (value === "" || /^\d*\.?\d*$/.test(value)) { setAmount(value); setAmountError(""); } }} className="min-h-[44px] w-full rounded-xl border border-zinc-300 bg-transparent px-4 py-3 font-mono text-xl dark:border-zinc-600" />
            <div className="grid grid-cols-4 gap-2">{([25, 50, 75, 100] as const).map((pct) => <button key={pct} type="button" className={secondary} onClick={() => setAmount(((balanceNum * pct) / 100).toFixed(2))}>{pct}%</button>)}</div>
            {(amountError || recipientErr) && <p data-cy="modal-amount-error" role="alert" className="flex items-center gap-2 text-sm text-red-600"><AlertCircle size={16} />{amountError || recipientErr}</p>}
            <button data-cy="modal-next-btn" type="button" className={primary} onClick={() => void next()}>Next</button>
          </div>}
          {step === 2 && (type === "deposit" || type === "withdraw") && <div data-cy="modal-step-2">
            <PreSignBreakdown type={type} amount={amount} sharePrice={sharePrice} onCancel={() => setStep(1)} onProceed={() => { setStep(3); void submit(); }} />
          </div>}
          {step === 2 && type === "harvest" && <div data-cy="modal-step-2" className="flex flex-col gap-4">
            <dl className="space-y-3 rounded-xl bg-zinc-50 p-4 dark:bg-zinc-800"><div className="flex justify-between"><dt>Amount</dt><dd data-cy="modal-review-amount" className="font-mono">{amount}</dd></div><div className="flex justify-between"><dt>Base fee</dt><dd data-cy="modal-base-fee">{gasEstimate?.baseFee ?? "0.001"} XLM</dd></div><div className="flex justify-between"><dt>Priority fee</dt><dd data-cy="modal-priority-fee">{gasEstimate?.priorityFee ?? "0.0005"} XLM</dd></div><div className="flex justify-between"><dt>Total gas</dt><dd data-cy="modal-gas-estimate">{gasEstimate?.totalGas ?? "0.0015"} XLM</dd></div><div className="flex justify-between border-t pt-3 font-semibold"><dt>Total with gas</dt><dd data-cy="modal-total">{totalWithGas.toFixed(4)}</dd></div></dl>
            <div className="flex gap-3"><button data-cy="modal-back-btn" type="button" className={`${secondary} flex-1`} onClick={() => setStep(1)}>Back</button><button data-cy="modal-next-btn" type="button" className={`${primary} flex-1`} disabled={gasLoading || totalWithGas > balanceNum} onClick={() => void next()}>{gasLoading ? "Estimating…" : "Confirm"}</button></div>
          </div>}
          {step === 3 && <div data-cy="modal-step-3" className="flex flex-col items-center gap-4 py-5 text-center">
            {status === "pending" && <><span className="h-6 w-6 animate-spin rounded-full border-2 border-zinc-300 border-t-zinc-900" /><p>Confirming in wallet…</p></>}
            {status === "success" && <><CheckCircle size={48} className="text-emerald-600" /><p className="font-semibold">{label} successful!</p><ExplorerMenu data-cy="modal-tx-hash" value={txHash} type="tx" className="font-mono text-blue-600" /><button type="button" className={primary} onClick={() => close("success")}>Done</button></>}
            {status === "error" && <><XCircle size={48} className="text-red-600" /><p data-cy="modal-error" role="alert" className="text-red-600">{txError || "Transaction failed"}</p>{retryCount < 3 && <button data-cy="modal-retry-btn" type="button" className={primary} onClick={() => void submit(true)}>Retry</button>}<button type="button" className={secondary} onClick={() => setStep(1)}>Start Over</button><button type="button" className={secondary} onClick={() => close("error")}>Close</button></>}
          </div>}
        </div>
      </div>
    </div>
  );
}
