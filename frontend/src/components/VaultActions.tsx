"use client";

/**
 * VaultActions (#478 update, #269 keyboard shortcuts update)
 *
 * Deposit / Withdraw action panel.
 * The Deposit button now uses <DepositButton> which shows:
 *   - Spinner while a deposit is pending
 *   - Checkmark on success (auto-resets after 2 s)
 *   - × on failure (auto-resets after 2 s)
 *
 * #269: accepts an optional `externalModal` prop so that keyboard
 * shortcuts registered in a parent component can open a modal
 * without pointer interaction.
 */

import { useState, useEffect } from "react";
import { useWalletStore } from "@/lib/walletStore";
import TransactionModal from "./TransactionModal";
import DepositButton, { type ButtonTxState } from "./DepositButton";
import { useOnboarding } from "@/components/OnboardingChecklist";

type Tab = "deposit" | "withdraw";

interface VaultActionsProps {
  isPaused?: boolean;
  sharePrice?: string;
  sharePriceUpdatedAt?: number;
  initialAction?: Tab | null;
  initialAmount?: string | null;
  onDeepLinkHandled?: () => void;
  /**
   * When set by a parent (e.g. via keyboard shortcut), immediately opens
   * the specified modal.  The parent is responsible for resetting this to
   * `null` after the modal closes (via `onExternalModalClose`).
   */
  externalModal?: Tab | null;
  /** Called after an externally-triggered modal has been closed. */
  onExternalModalClose?: () => void;
}

export default function VaultActions({
  isPaused,
  sharePrice,
  sharePriceUpdatedAt,
  initialAction,
  initialAmount,
  onDeepLinkHandled,
  externalModal,
  onExternalModalClose,
}: VaultActionsProps = {}) {
  const [tab, setTab] = useState<Tab>("deposit");
  const [modal, setModal] = useState<Tab | null>(null);
  const [balance, setBalance] = useState("0");
  const [depositState, setDepositState] = useState<ButtonTxState>("idle");
  const address = useWalletStore((state) => state.address);
  const { markComplete } = useOnboarding();

  useEffect(() => {
    setBalance("0");
    if (!address) return;
    const controller = new AbortController();
    const base = process.env.NEXT_PUBLIC_API_URL ?? "";
    fetch(
      `${base}/api/vault/balance_of?address=${encodeURIComponent(address)}`,
      {
        signal: controller.signal,
      },
    )
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (!controller.signal.aborted && data?.balance != null)
          setBalance(String(data.balance));
      })
      .catch(() => {});
    return () => controller.abort();
  }, [address]);

  // Sync the internal modal state when the parent requests an open.
  useEffect(() => {
    if (isPaused) return;
    const requested = externalModal ?? initialAction;
    if (requested) {
      if (requested === "deposit") {
        setTab("deposit");
        setDepositState("pending");
      } else {
        setTab("withdraw");
      }
      setModal(requested);
    }
  }, [externalModal, initialAction, isPaused]);

  /**
   * Called when TransactionModal closes.
   * Accepts an optional outcome so we can animate the button.
   */
  function handleModalClose(type: Tab, outcome?: "success" | "error") {
    setModal(null);
    // Notify the parent that an externally-triggered modal has closed.
    onExternalModalClose?.();
    if (initialAction === type) onDeepLinkHandled?.();

    if (type === "deposit") {
      if (outcome === "success") {
        markComplete("make_first_deposit");
        setDepositState("success");
        setTimeout(() => setDepositState("idle"), 2000);
      } else if (outcome === "error") {
        setDepositState("error");
        setTimeout(() => setDepositState("idle"), 2000);
      } else {
        setDepositState("idle");
      }
    }
  }

  function handleOpenDeposit() {
    setDepositState("pending");
    setModal("deposit");
  }

  return (
    <section className="w-full rounded-xl border border-zinc-200 p-4 dark:border-zinc-700">
      {/* Tabs */}
      <div className="flex gap-2 mb-4">
        <button
          data-cy="deposit-tab"
          onClick={() => setTab("deposit")}
          className={`flex-1 rounded-lg py-2 text-sm font-semibold transition-colors ${
            tab === "deposit"
              ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-black"
              : "border border-zinc-300 hover:bg-zinc-50 dark:border-zinc-600 dark:hover:bg-zinc-800"
          }`}
        >
          Deposit
        </button>
        <button
          data-cy="withdraw-tab"
          onClick={() => setTab("withdraw")}
          className={`flex-1 rounded-lg py-2 text-sm font-semibold transition-colors ${
            tab === "withdraw"
              ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-black"
              : "border border-zinc-300 hover:bg-zinc-50 dark:border-zinc-600 dark:hover:bg-zinc-800"
          }`}
        >
          Withdraw
        </button>
      </div>

      <p className="text-sm text-zinc-500 mb-4">
        Balance:{" "}
        <span
          data-cy="vault-balance"
          className="font-mono font-semibold text-zinc-800 dark:text-zinc-200"
        >
          {balance}
        </span>
      </p>

      {/* Deposit tab — uses animated DepositButton */}
      {tab === "deposit" && (
        <DepositButton
          disabled={isPaused}
          data-cy="open-deposit-modal"
          txState={depositState}
          onClick={handleOpenDeposit}
          className="w-full"
        >
          Deposit
        </DepositButton>
      )}

      {/* Withdraw tab — standard button */}
      {tab === "withdraw" && (
        <button
          disabled={isPaused}
          data-cy="open-withdraw-modal"
          onClick={() => setModal("withdraw")}
          className="w-full rounded-lg bg-zinc-900 py-2.5 text-sm font-semibold text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-black dark:hover:bg-zinc-300"
        >
          Withdraw
        </button>
      )}

      {/* Modal */}
      {modal && !isPaused && (
        <TransactionModal
          type={modal}
          balance={balance}
          sharePrice={sharePrice}
          sharePriceUpdatedAt={sharePriceUpdatedAt}
          initialAmount={
            modal === initialAction ? (initialAmount ?? undefined) : undefined
          }
          onClose={(outcome) => handleModalClose(modal, outcome)}
        />
      )}
    </section>
  );
}
