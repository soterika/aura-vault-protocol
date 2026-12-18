"use client";

import React, { useEffect, useState, useCallback } from 'react';

const ONBOARDING_DISMISSED_KEY = 'aura_vault_deposit_onboarding_dismissed';
const FREIGHTER_INSTALL_URL = 'https://www.freighter.app/';
const TOTAL_STEPS = 3;

export interface FirstTimeDepositOnboardingModalProps {
  /** Live vault APY percentage (e.g. 8.5 for 8.5%) */
  apy?: number;
  /** Live vault Total Value Locked in USD */
  tvl?: number;
  /** Current share price in USD (defaults to 1.0 if unavailable) */
  sharePrice?: number;
  /** Whether a wallet is already connected */
  walletConnected?: boolean;
  /** Optional callback when user clicks connect wallet */
  onConnectWallet?: () => void;
  /** Optional callback when modal is dismissed */
  onDismiss?: () => void;
  /** Force-open for testing or manual replay */
  forceOpen?: boolean;
}

interface FreighterWindow extends Window {
  freighterApi?: {
    isConnected?: () => Promise<boolean>;
    getPublicKey?: () => Promise<string>;
  };
  freighter?: unknown;
}

const TOOLTIPS = [
  {
    id: 'deposit',
    label: '1. Deposit Asset',
    description: 'You deposit XLM or USDC into the Aura Vault smart contract.',
  },
  {
    id: 'shares',
    label: '2. Mint Vault Shares',
    description:
      'You receive proportional vault shares based on the current share price (Deposits / Total Shares).',
  },
  {
    id: 'compound',
    label: '3. Auto-Compounding',
    description:
      'Yield earned by the vault is automatically reinvested, increasing the value of each share over time.',
  },
];

export const FirstTimeDepositOnboardingModal: React.FC<
  FirstTimeDepositOnboardingModalProps
> = ({
  apy = 0,
  tvl = 0,
  sharePrice = 1,
  walletConnected = false,
  onConnectWallet,
  onDismiss,
  forceOpen = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [step, setStep] = useState(1);
  const [activeTooltip, setActiveTooltip] = useState<string>('deposit');
  const [freighterInstalled, setFreighterInstalled] = useState<boolean>(false);
  const [simAmount, setSimAmount] = useState<string>('100');

  useEffect(() => {
    if (forceOpen) {
      setIsOpen(true);
      return;
    }
    try {
      const dismissed = window.localStorage.getItem(ONBOARDING_DISMISSED_KEY);
      if (!dismissed) {
        setIsOpen(true);
      }
    } catch {
      // Ignore storage errors in restricted environments
    }
  }, [forceOpen]);

  const detectFreighter = useCallback(() => {
    if (typeof window === 'undefined') return;
    const win = window as FreighterWindow;
    setFreighterInstalled(Boolean(win.freighterApi || win.freighter));
  }, []);

  useEffect(() => {
    detectFreighter();
  }, [detectFreighter, step]);

  const handleClose = useCallback(() => {
    setIsOpen(false);
    try {
      window.localStorage.setItem(ONBOARDING_DISMISSED_KEY, 'true');
    } catch {
      // Ignore storage errors
    }
    onDismiss?.();
  }, [onDismiss]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, handleClose]);

  if (!isOpen) return null;

  const parsedAmount = Math.max(0, Number.parseFloat(simAmount) || 0);
  const effectiveSharePrice = sharePrice > 0 ? sharePrice : 1;
  const estimatedShares = parsedAmount / effectiveSharePrice;
  const projectedYearlyYield = parsedAmount * (apy / 100);
  const projectedTotal = parsedAmount + projectedYearlyYield;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-modal-title"
    >
      <div className="relative w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl p-6">
        {/* Header & Progress */}
        <div className="flex items-center justify-between mb-4">
          <span
            className="inline-flex items-center rounded-full bg-indigo-50 dark:bg-indigo-950 px-3 py-1 text-xs font-semibold text-indigo-700 dark:text-indigo-300"
            data-testid="onboarding-progress"
          >
            {step} / {TOTAL_STEPS}
          </span>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close onboarding modal"
            className="rounded-lg p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            ✕
          </button>
        </div>

        {/* Step 1: Animated Vault Diagram with Tooltips */}
        {step === 1 && (
          <div>
            <h2
              id="onboarding-modal-title"
              className="text-xl font-bold text-slate-900 dark:text-white mb-2"
            >
              How Aura Vaults Work
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mb-5">
              Hover or select each stage below to see how share-based vaults and
              auto-compounding work.
            </p>

            {/* Animated Diagram */}
            <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 p-4 mb-4 border border-slate-200 dark:border-slate-700">
              {TOOLTIPS.map((item, idx) => {
                const isActive = activeTooltip === item.id;
                return (
                  <React.Fragment key={item.id}>
                    <button
                      type="button"
                      onMouseEnter={() => setActiveTooltip(item.id)}
                      onFocus={() => setActiveTooltip(item.id)}
                      onClick={() => setActiveTooltip(item.id)}
                      className={`flex-1 rounded-lg p-3 text-center text-xs font-semibold transition-all duration-300 ${
                        isActive
                          ? 'bg-indigo-600 text-white shadow-md scale-105'
                          : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {item.label}
                    </button>
                    {idx < TOOLTIPS.length - 1 && (
                      <span
                        aria-hidden="true"
                        className="text-indigo-500 font-bold animate-pulse"
                      >
                        →
                      </span>
                    )}
                  </React.Fragment>
                );
              })}
            </div>

            {/* Active Tooltip Box */}
            <div
              role="status"
              className="rounded-lg bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 p-3 text-sm text-indigo-900 dark:text-indigo-200"
            >
              {TOOLTIPS.find((t) => t.id === activeTooltip)?.description}
            </div>
          </div>
        )}

        {/* Step 2: Wallet Detection */}
        {step === 2 && (
          <div>
            <h2
              id="onboarding-modal-title"
              className="text-xl font-bold text-slate-900 dark:text-white mb-2"
            >
              Connect Your Stellar Wallet
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mb-5">
              Aura Vault uses Stellar smart contracts. You&apos;ll need the
              Freighter browser extension to sign deposits and withdrawals.
            </p>

            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-slate-800 dark:text-slate-200">
                  Freighter Extension
                </span>
                <span
                  className={`text-xs font-semibold px-2.5 py-0.5 rounded-full ${
                    walletConnected
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                      : freighterInstalled
                        ? 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300'
                        : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                  }`}
                >
                  {walletConnected
                    ? 'Connected'
                    : freighterInstalled
                      ? 'Detected'
                      : 'Not Detected'}
                </span>
              </div>

              {!freighterInstalled && !walletConnected ? (
                <div className="space-y-3">
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Freighter was not detected in your browser. Install it to
                    get started, then click Re-check.
                  </p>
                  <div className="flex items-center gap-3">
                    <a
                      href={FREIGHTER_INSTALL_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 transition-colors"
                    >
                      Install Freighter ↗
                    </a>
                    <button
                      type="button"
                      onClick={detectFreighter}
                      className="rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      Re-check
                    </button>
                  </div>
                </div>
              ) : (
                !walletConnected &&
                onConnectWallet && (
                  <button
                    type="button"
                    onClick={onConnectWallet}
                    className="w-full rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 transition-colors"
                  >
                    Connect Freighter Wallet
                  </button>
                )
              )}
            </div>
          </div>
        )}

        {/* Step 3: Read-only Deposit Simulator */}
        {step === 3 && (
          <div>
            <h2
              id="onboarding-modal-title"
              className="text-xl font-bold text-slate-900 dark:text-white mb-2"
            >
              Preview Your First Deposit
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mb-4">
              Simulate a deposit using live vault metrics (read-only, no
              transaction is sent).
            </p>

            <div className="mb-4">
              <label
                htmlFor="onboarding-sim-amount"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                Simulated Deposit (USD)
              </label>
              <input
                id="onboarding-sim-amount"
                type="number"
                min="0"
                step="10"
                value={simAmount}
                onChange={(e) => setSimAmount(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-4 space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">
                  Live Vault APY
                </span>
                <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                  {apy.toFixed(2)}%
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">
                  Live Vault TVL
                </span>
                <span className="font-medium text-slate-900 dark:text-white">
                  ${tvl.toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">
                  Estimated Shares Minted
                </span>
                <span className="font-semibold text-slate-900 dark:text-white">
                  {estimatedShares.toFixed(4)} shares
                </span>
              </div>
              <div className="flex justify-between border-t border-slate-200 dark:border-slate-700 pt-2">
                <span className="text-slate-500 dark:text-slate-400">
                  Projected 1-Year Value
                </span>
                <span className="font-bold text-indigo-600 dark:text-indigo-400">
                  ${projectedTotal.toFixed(2)}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Footer Navigation */}
        <div className="mt-6 flex items-center justify-between">
          <button
            type="button"
            onClick={handleClose}
            className="text-xs font-medium text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200"
          >
            Skip (Esc)
          </button>

          <div className="flex items-center gap-2">
            {step > 1 && (
              <button
                type="button"
                onClick={() => setStep((s) => Math.max(1, s - 1))}
                className="rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-1.5 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Back
              </button>
            )}
            {step < TOTAL_STEPS ? (
              <button
                type="button"
                onClick={() => setStep((s) => Math.min(TOTAL_STEPS, s + 1))}
                className="rounded-lg bg-indigo-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-indigo-700 transition-colors"
              >
                Next
              </button>
            ) : (
              <button
                type="button"
                onClick={handleClose}
                className="rounded-lg bg-emerald-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-emerald-700 transition-colors"
              >
                Get Started
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default FirstTimeDepositOnboardingModal;
