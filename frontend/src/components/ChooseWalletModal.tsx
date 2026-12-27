"use client";

import { WalletDialog } from "./WalletDialog";
import { X, AlertCircle } from "lucide-react";
import { WALLET_ADAPTERS, type WalletAdapter, type WalletAdapterId } from "@/lib/wallets";
import { WalletLogo } from "./WalletLogo";

const installLinks: Partial<Record<WalletAdapterId, string>> = {
  freighter: "https://www.freighter.app/",
  metamask: "https://metamask.io/download/",
  coinbase: "https://www.coinbase.com/wallet",
};

export interface ChooseWalletModalProps {
  isOpen: boolean;
  onClose: () => void;
  installedWallets: WalletAdapter[];
  onSelectWallet: (id: WalletAdapterId) => Promise<void>;
  isConnecting?: boolean;
  errorMessage?: string | null;
}

export function ChooseWalletModal({
  isOpen,
  onClose,
  installedWallets,
  onSelectWallet,
  isConnecting = false,
  errorMessage = null,
}: ChooseWalletModalProps) {
  if (!isOpen) return null;

  return (
    <WalletDialog titleId="choose-wallet-title" onClose={onClose}>
      <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-6 text-zinc-900 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100">
        <div className="flex items-center justify-between border-b border-zinc-100 pb-4 dark:border-zinc-800">
          <div>
            <h2 id="choose-wallet-title" className="text-lg font-semibold tracking-tight">
              Choose Wallet
            </h2>
            <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
              Select an installed wallet to connect
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-600 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
          >
            <X size={18} />
          </button>
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="mt-4 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300"
          >
            <AlertCircle size={15} className="shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        <div className="mt-4 space-y-2">
          {installedWallets.length === 0 && (
            <p className="py-6 text-center text-sm text-zinc-500 dark:text-zinc-400">
              No supported wallets detected. Install Freighter, MetaMask, or Coinbase Wallet to continue.
            </p>
          )}
          {Object.values(WALLET_ADAPTERS).map((adapter) => {
            const installed = installedWallets.some(({ id }) => id === adapter.id);
            const url = installLinks[adapter.id];
            const description = `availability-${adapter.id}`;
            if (!installed && url) {
              return (
                <a key={adapter.id} href={url} target="_blank" rel="noopener noreferrer"
                  aria-label={`Install ${adapter.name}`} aria-describedby={description}
                  className="block rounded-xl border p-3 text-sm">
                  Install {adapter.name}
                  <span id={description} className="block text-xs">
                    Not installed · Opens external site in a new tab
                  </span>
                </a>
              );
            }
            return (
              <button
                key={adapter.id}
                type="button"
                disabled={!installed || isConnecting}
                aria-label={adapter.name}
                aria-describedby={description}
                onClick={() => void onSelectWallet(adapter.id)}
                data-testid={`choose-wallet-${adapter.id}`}
                className="flex w-full items-center justify-between rounded-xl border border-zinc-200 px-4 py-3 text-left transition-colors hover:border-indigo-500 hover:bg-indigo-50/40 disabled:opacity-50 dark:border-zinc-800 dark:hover:border-indigo-400 dark:hover:bg-indigo-950/30"
              >
                <div className="flex items-center gap-3">
                  <WalletLogo walletId={adapter.id} size={24} />
                  <span className="text-sm font-medium">{adapter.name}</span>
                </div>
                <span id={description} className="text-xs font-medium">
                  {!installed ? "Unavailable" : isConnecting ? "Connection in progress" : "Installed · Connect"}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </WalletDialog>
  );
}
