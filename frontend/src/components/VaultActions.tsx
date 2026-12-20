"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import TransactionModal from "./TransactionModal";
import DepositButton, { type ButtonTxState } from "./DepositButton";
import { useOnboarding } from "@/components/OnboardingChecklist";
import { useWalletStore } from "@/lib/walletStore";
import { useVaultPause } from "@/lib/useVaultPause";
import type { DeepLinkAction } from "@/lib/useDeepLink";

type Tab = "deposit" | "withdraw" | "harvest";
type ExternalModal = "deposit" | "withdraw" | null;
type BalanceState =
  | { address: null; status: "disconnected" }
  | { address: string; status: "loading" | "error" }
  | { address: string; status: "ready"; balance: string };

export interface VaultActionsProps {
  isPaused?: boolean;
  externalModal?: ExternalModal;
  onExternalModalClose?: () => void;
  initialAction?: DeepLinkAction | null;
  initialAmount?: string | null;
  onDeepLinkHandled?: () => void;
}

export default function VaultActions({
  isPaused: isPausedProp,
  externalModal,
  onExternalModalClose,
  initialAction = null,
  initialAmount = null,
  onDeepLinkHandled,
}: VaultActionsProps = {}) {
  const [tab, setTab] = useState<Tab>(initialAction ?? "deposit");
  const [modal, setModal] = useState<Tab | null>(null);
  const address = useWalletStore((state) => state.connected ? state.address : null);
  const [balanceState, setBalanceState] = useState<BalanceState>({ address: null, status: "disconnected" });
  const [sharePrice, setSharePrice] = useState("1.0");
  const [sharePriceUpdatedAt, setSharePriceUpdatedAt] = useState<number>();
  const [depositState, setDepositState] = useState<ButtonTxState>("idle");
  const deepLinkFired = useRef(false);
  const { markComplete } = useOnboarding();
  const { isPaused: localPaused } = useVaultPause();
  const paused = isPausedProp ?? localPaused;

  const fetchBalance = useCallback(async (walletAddress: string, signal?: AbortSignal) => {
    setBalanceState({ address: walletAddress, status: "loading" });
    try {
      const apiBase = process.env.NEXT_PUBLIC_API_URL ?? "";
      const response = await fetch(
        `${apiBase}/api/vault/balance_of?address=${encodeURIComponent(walletAddress)}`,
        { signal },
      );
      if (!response.ok) throw new Error("Balance request failed");
      const result: unknown = await response.json();
      if (typeof result !== "object" || result === null || !("balance" in result)) {
        throw new Error("Balance response is unavailable");
      }
      const value = (result as { balance: unknown }).balance;
      if (typeof value !== "string" && typeof value !== "number") {
        throw new Error("Balance response is unavailable");
      }
      const nextBalance = String(value).trim();
      if (!nextBalance || !Number.isFinite(Number(nextBalance)) || Number(nextBalance) < 0) {
        throw new Error("Balance response is invalid");
      }
      if (signal?.aborted) return;
      setBalanceState({ address: walletAddress, status: "ready", balance: nextBalance });
      const data = result as { sharePrice?: string; share_price?: string; sharePriceUpdatedAt?: number; share_price_updated_at?: number };
      const price = data.sharePrice ?? data.share_price;
      if (price !== undefined) setSharePrice(price);
      const updatedAt = data.sharePriceUpdatedAt ?? data.share_price_updated_at;
      if (updatedAt !== undefined) setSharePriceUpdatedAt(updatedAt);
    } catch {
      if (!signal?.aborted) setBalanceState({ address: walletAddress, status: "error" });
    }
  }, []);

  useEffect(() => {
    if (!address) {
      setBalanceState({ address: null, status: "disconnected" });
      return;
    }
    const controller = new AbortController();
    void fetchBalance(address, controller.signal);
    return () => controller.abort();
  }, [address, fetchBalance]);

  const balance = balanceState.status === "ready" && balanceState.address === address
    ? balanceState.balance
    : null;
  const balanceLoading = Boolean(address) && (balanceState.address !== address || balanceState.status === "loading");
  const balanceUnavailable = Boolean(address) && balanceState.address === address && balanceState.status === "error";
  const balanceReady = Boolean(address) && balance !== null;

  useEffect(() => {
    if (!externalModal) return;
    setTab(externalModal);
    if (externalModal === "deposit") setDepositState("pending");
    setModal(externalModal);
  }, [externalModal]);

  useEffect(() => {
    if (deepLinkFired.current || !initialAction) return;
    deepLinkFired.current = true;
    setTab(initialAction);
    if (initialAction === "deposit") setDepositState("pending");
    setModal(initialAction);
  }, [initialAction]);

  function handleOpenDeposit() {
    if (paused) return;
    setDepositState("pending");
    setModal("deposit");
  }

  function handleModalClose(type: Tab, outcome?: "success" | "error") {
    setModal(null);
    if (type === "deposit") {
      if (outcome === "success") {
        markComplete("make_first_deposit");
        setDepositState("success");
        window.setTimeout(() => setDepositState("idle"), 2000);
      } else if (outcome === "error") {
        setDepositState("error");
        window.setTimeout(() => setDepositState("idle"), 2000);
      } else {
        setDepositState("idle");
      }
    }
    if (deepLinkFired.current) {
      onDeepLinkHandled?.();
      deepLinkFired.current = false;
    }
    if (externalModal) onExternalModalClose?.();
    if (address) void fetchBalance(address);
  }

  const buttonClass = "w-full rounded-lg py-2.5 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50";
  const selectedClass = "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-black";
  const unselectedClass = "border border-zinc-300 hover:bg-zinc-50 dark:border-zinc-600 dark:hover:bg-zinc-800";

  return (
    <section className="w-full rounded-xl border border-zinc-200 p-4 dark:border-zinc-700" aria-label="Vault actions">
      <div className="mb-4 flex gap-2" role="tablist" aria-label="Action type">
        {(["deposit", "withdraw", "harvest"] as const).map((action) => <button key={action} type="button" role={action === "harvest" ? undefined : "tab"} aria-selected={action === "harvest" ? undefined : tab === action} data-cy={`${action}-tab`} onClick={() => setTab(action)} className={`flex-1 rounded-lg py-2 text-sm font-semibold capitalize ${tab === action ? selectedClass : unselectedClass}`}>{action}</button>)}
      </div>
      <p className="mb-4 text-sm text-zinc-500" aria-live="polite">Balance: <span data-cy="vault-balance" className="font-mono font-semibold text-zinc-800 dark:text-zinc-200">{!address ? "Connect wallet" : balanceLoading ? "Loading…" : balanceUnavailable ? "Unavailable" : balance}</span></p>
      {balanceUnavailable && <button type="button" onClick={() => { if (address) void fetchBalance(address); }} className="mb-3 text-xs text-indigo-600 underline">Retry balance</button>}
      {paused && <p className="mb-3 text-xs font-medium text-red-600 dark:text-red-400" aria-live="polite">Actions are disabled while the vault is paused.</p>}
      {tab === "deposit" && <DepositButton data-cy="open-deposit-modal" txState={depositState} onClick={handleOpenDeposit} disabled={paused || !balanceReady} className="w-full">{paused ? "Vault Paused" : balanceLoading ? "Loading balance…" : balanceUnavailable ? "Balance unavailable" : !address ? "Connect Wallet" : "Deposit"}</DepositButton>}
      {tab === "withdraw" && <button data-cy="open-withdraw-modal" type="button" disabled={paused || !balanceReady} aria-disabled={paused || !balanceReady} onClick={() => !paused && balanceReady && setModal("withdraw")} className={`${buttonClass} ${selectedClass}`}>Withdraw</button>}
      {tab === "harvest" && <button data-cy="open-harvest-modal" type="button" disabled={paused || !balanceReady} aria-disabled={paused || !balanceReady} onClick={() => !paused && balanceReady && setModal("harvest")} className={`${buttonClass} ${selectedClass}`}>Harvest</button>}
      {modal && !paused && balance !== null && <TransactionModal type={modal} balance={balance} sharePrice={sharePrice} sharePriceUpdatedAt={sharePriceUpdatedAt} initialAmount={modal === initialAction ? (initialAmount ?? undefined) : undefined} onClose={(outcome) => handleModalClose(modal, outcome)} />}
    </section>
  );
}
