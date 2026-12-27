"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import WalletConnect from "./WalletConnect";
import VaultActions from "./VaultActions";
import { useOnboarding } from "@/components/OnboardingChecklist";
import { FinancialValue } from "./FinancialValue";
import { EmptyState } from "./EmptyState";
import { useWalletStore } from "@/lib/walletStore";
import { useAnimatedNumber } from "@/lib/useAnimatedNumber";
import {
  useKeyboardShortcuts,
  type ShortcutAction,
} from "@/lib/useKeyboardShortcuts";
import { KeyboardShortcutHelp } from "./KeyboardShortcutHelp";

import { useRouter } from "next/navigation";
import { ExplorerLink } from "./ExplorerLink";
import type { DeepLinkAction } from "@/lib/useDeepLink";
import VaultPauseBanner from "./VaultPauseBanner";
import AdminPauseControls from "./AdminPauseControls";
import { useVaultPause } from "@/lib/useVaultPause";
import { PrintPortfolioButton } from "./PrintPortfolioButton";
import WalletConnect from "./WalletConnect";
import VaultActions from "./VaultActions";
import {
  OnboardingChecklist,
  useOnboarding,
} from "@/components/OnboardingChecklist";
import { FinancialValue } from "./FinancialValue";
import { EmptyState } from "./EmptyState";
import { AnimatedShareBalance } from "./AnimatedShareBalance";
import { useAnimatedNumber } from "@/lib/useAnimatedNumber";
import { VaultCapacityBar } from "./VaultCapacityBar";
import { useWalletStore } from "@/lib/walletStore";

interface VaultStats {
  tvl: string;
  apy: string;
  userBalance: string;
  userShares: string;
  pricePerShare: string;
  sharePriceUpdatedAt?: number;
}

interface Transaction {
  id: string;
  type: "deposit" | "withdraw" | "harvest";
  amount: string;
  timestamp: number;
  hash: string;
}

/** Modal type driven by keyboard shortcuts */
type ShortcutModal = "deposit" | "withdraw" | null;

function StatCard({
  label,
  value,
  rawValue,
  decimals,
  suffix,
  sub,
  testId,
  cy,
}: {
  label: string;
  value: string;
  rawValue?: number;
  decimals?: number;
  suffix?: string;
  sub?: string;
  testId?: string;
  cy: string;
}) {
  const animatedValue = useAnimatedNumber(rawValue ?? 0, { decimals });
  const displayValue =
    rawValue !== undefined ? `${animatedValue}${suffix ?? ""}` : value;

  return (
    <div
      data-testid={testId}
      data-cy={cy}
      className="flex flex-col gap-1 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-700 dark:bg-zinc-900"
    >
      <span className="text-xs font-medium uppercase tracking-wide text-zinc-500">
        {label}
      </span>
      <span className="font-mono text-2xl font-semibold text-zinc-900 dark:text-zinc-50">
        {displayValue}
      </span>
      {sub && <span className="text-xs text-zinc-400">{sub}</span>}
    </div>
  );
}

function TxRow({ tx }: { tx: Transaction }) {
  const sentimentMap = {
    deposit: "positive" as const,
    withdraw: "negative" as const,
    harvest: "warning" as const,
  };
  const iconMap = {
    deposit: "↓",
    withdraw: "↑",
    harvest: "⚡",
  };

  return (
    <div className="flex items-center justify-between border-b border-zinc-100 py-2.5 last:border-0 dark:border-zinc-800">
      <div className="flex items-center gap-3">
        <span aria-hidden="true">
          <FinancialValue
            value={icon[tx.type]}
            sentiment={sentiment[tx.type]}
            className="text-lg"
          />
        </span>

        <div>
          <p className="text-sm font-medium capitalize text-zinc-800 dark:text-zinc-200">
            {tx.type}
          </p>

          <p className="font-mono text-xs text-zinc-400">{tx.timestamp}</p>
        </div>
      </div>

      <div className="text-right">
        <p className="font-mono text-sm font-semibold text-zinc-800 dark:text-zinc-200">
          {tx.amount}
        </p>

        <ExplorerLink type="tx" id={tx.hash} />
        <ExplorerMenu value={tx.hash} type="tx" />
      </div>
    </div>
  );
}

const MOCK_TXS: Transaction[] = [
  {
    id: "1",
    type: "deposit",
    amount: "500 USDC",
    timestamp: 1787688610304,
    hash: "abc123def456",
  },
  {
    id: "2",
    type: "harvest",
    amount: "12.5 USDC",
    timestamp: 1787685010304,
    hash: "fff999aaa111",
  },
  {
    id: "3",
    type: "withdraw",
    amount: "100 USDC",
    timestamp: 1787602210304,
    hash: "dead1234beef",
  },
];

export default function VaultDashboard({
  initialAction, initialAmount, onDeepLinkHandled,
}: {
  initialAction?: DeepLinkAction | null;
  initialAmount?: string | null;
  onDeepLinkHandled?: () => void;
} = {}) {
  const connectedAddress = useWalletStore((state) => state.address);
  const { isPaused, refresh } = useVaultPause();
  const [stats, setStats] = useState<VaultStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [liveMsg, setLiveMsg] = useState("");

  // ── Keyboard shortcut state ───────────────────────────────────────────────
  /** Which modal (if any) was opened via a keyboard shortcut */
  const [shortcutModal, setShortcutModal] = useState<ShortcutModal>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [shortcutsEnabled, setShortcutsEnabled] = useState(true);
  const { connected, address: connectedAddress } = useWalletStore();
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const { markComplete } = useOnboarding();

  // Mark "view_dashboard" milestone when dashboard is first viewed
  useEffect(() => {
    markComplete("view_dashboard");
  }, [markComplete]);

  const fetchStats = useCallback(async () => {
    const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "";
    try {
      const [assetsRes, apyRes] = await Promise.all([
        fetch(`${process.env.NEXT_PUBLIC_API_URL ?? ""}/api/vault/total_assets`),
        fetch(`${process.env.NEXT_PUBLIC_API_URL ?? ""}/api/vault/apy`),
      ]);

      const assets = assetsRes.ok ? await assetsRes.json() : { total: "0" };

      const apyData = apyRes.ok ? await apyRes.json() : { apy: "0" };

      setStats({
        tvl: String(assets.total ?? "0"),
        apy: String(apy.apy ?? "0"),
        userBalance: String(assets.userBalance ?? "—"),
        userShares: String(assets.userShares ?? "—"),
        pricePerShare: String(assets.pricePerShare ?? "1.0000"),
        sharePriceUpdatedAt: Date.now(),
      });
    } catch {
      setStats({
        tvl: "—",
        apy: "—",
        userBalance: "—",
        userShares: "—",
        pricePerShare: "—",
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchStats();
  }, [fetchStats]);

  useEffect(() => {
    const wsUrl =
      typeof window !== "undefined"
        ? (process.env.NEXT_PUBLIC_WS_URL ??
          `ws://${window.location.host}/api/ws/vault`)
        : null;

    if (!wsUrl) return;

    let ws: WebSocket;
    let reconnectTimer: ReturnType<typeof setTimeout>;

    function connect() {
      ws = new WebSocket(wsUrl!);
      wsRef.current = ws;

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data as string);

          if (msg.type === "vault_update") {
            setStats((prev) =>
              prev
                ? {
                    ...prev,
                    tvl: msg.tvl ?? prev.tvl,
                    apy: msg.apy ?? prev.apy,
                  }
                : prev,
            );

            setLiveMsg("Balance updated");

            setTimeout(() => {
              setLiveMsg("");
            }, 3000);
          }
        } catch {
          // Ignore malformed WebSocket messages.
        }
      };

      ws.onclose = () => {
        reconnectTimer = setTimeout(connect, 5000);
      };
    }

    connect();

    return () => {
      if (ws) ws.onclose = null;
      ws?.close();
      clearTimeout(reconnectTimer);
    };
  }, []);

  // ── Keyboard shortcut definitions ─────────────────────────────────────────
  const router = useRouter();
  const [shortcutsEnabledByPref, setShortcutsEnabledByPref] = useState(true);

  useEffect(() => {
    try {
      const settings = localStorage.getItem("aura_settings");
      if (settings) {
        const parsed = JSON.parse(settings) as {
          keyboardShortcutsEnabled?: unknown;
        };
        if (typeof parsed.keyboardShortcutsEnabled === "boolean") {
          setShortcutsEnabled(parsed.keyboardShortcutsEnabled);
        }
      }
    } catch {
      // Keep the dashboard usable if saved browser settings are malformed.
    }
  }, []);

  const shortcuts = useMemo<ShortcutAction[]>(
    () => [
      {
        key: "d",
        label: "Open Deposit form",
        handler: () => setShortcutModal("deposit"),
      },
      {
        key: "w",
        label: "Open Withdraw form",
        handler: () => setShortcutModal("withdraw"),
      },
      {
        key: "/",
        label: "Focus search",
        handler: () => searchInputRef.current?.focus(),
      },
      {
        key: "h",
        label: "Navigate to transaction history",
        handler: () => router.push("/transactions"),
      },
      {
        key: "/",
        label: "Focus transaction search",
        handler: () => searchInputRef.current?.focus(),
      },
      {
        key: "l",
        label: "Navigate to leaderboard",
        handler: () => router.push("/leaderboard"),
      },
      {
        key: "/",
        label: "Search transactions",
        handler: () => searchInputRef.current?.focus(),
      },
      {
        key: "?",
        label: "Open keyboard shortcuts help modal",
        handler: () => setHelpOpen(true),
      },
      {
        key: "Escape",
        label: "Close any open modal",
        handler: () => {
          setHelpOpen(false);
          setShortcutModal(null);
        },
      },
    ],
    [router],
  );
  useKeyboardShortcuts(shortcuts, {
    disabled: !shortcutsEnabled || helpOpen || shortcutModal !== null,
  });

  const transactions = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return MOCK_TXS;
    return MOCK_TXS.filter((tx) =>
      `${tx.type} ${tx.amount} ${tx.hash}`.toLowerCase().includes(query),
    );
  }, [search]);

  // Disable all shortcuts while any modal (including the help dialog) is open
  // or when disabled in user preferences.
  const shortcutsDisabled =
    !shortcutsEnabledByPref || helpOpen || shortcutModal !== null;
  useKeyboardShortcuts(shortcuts, { disabled: shortcutsDisabled });

  const fmtNumber = (value: string) => {
    const number = parseFloat(value);

    if (Number.isNaN(number)) {
      return value;
    }

    return number.toLocaleString(undefined, {
      maximumFractionDigits: 4,
    });
  };

  return (
    <main className="relative z-0 mx-auto flex w-full max-w-4xl flex-col gap-8 px-4 py-8">
      <VaultPauseBanner isPaused={isPaused} />
      {/* ── Screen-reader live region ──────────────────────────────────────── */}
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="sr-only"
      >
        {liveMsg}
      </div>

      {/* ── Keyboard shortcut help dialog ──────────────────────────────────── */}
      <KeyboardShortcutHelp
        isOpen={helpOpen}
        onClose={() => setHelpOpen(false)}
        shortcuts={shortcuts}
      />

      <VaultPauseBanner isPaused={isPaused} />
      <PrintPortfolioButton />
      {/* ── Header ─────────────────────────────────────────────────────────── */}
      <div className="flex items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            Vault Dashboard
          </h1>

          <p className="text-sm text-zinc-500">
            Real-time overview of your Aura vault positions.
          </p>
        </div>

        {/* "?" shortcut hint button — always visible in the header */}
        <button
          type="button"
          onClick={() => setHelpOpen(true)}
          className={[
            "flex items-center gap-1.5 rounded-lg border border-zinc-200 px-3 py-1.5",
            "text-xs font-medium text-zinc-500 transition-colors",
            "hover:border-zinc-300 hover:text-zinc-700",
            "dark:border-zinc-700 dark:text-zinc-400 dark:hover:border-zinc-600 dark:hover:text-zinc-200",
            "focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-500",
          ].join(" ")}
          aria-label="Show keyboard shortcuts (press ?)"
          title="Keyboard shortcuts (?)"
        >
          <kbd className="font-mono text-xs">?</kbd>
          <span>Shortcuts</span>
        </button>
      </div>

      {/* ── Portfolio ──────────────────────────────────────────────────────── */}
      <section
        data-testid="portfolio-section"
        aria-label="Portfolio"
        className="relative z-0"
      >
        {loading ? (
          <div
            data-cy="stat-shares"
            className="flex flex-col gap-1 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-700 dark:bg-zinc-900"
          >
            {Array.from({ length: 4 }).map((_, index) => (
              <div
                key={index}
                className="h-24 rounded-xl border border-zinc-200 bg-zinc-100 animate-pulse dark:border-zinc-700 dark:bg-zinc-800"
              />
            ))}
          </div>
        ) : (
          <div
            className="relative z-0 grid grid-cols-2 gap-4 sm:grid-cols-4"
            role="region"
            aria-label="Vault statistics"
          >
            <StatCard
              testId="total-assets"
              label="TVL"
              value={fmtNumber(stats!.tvl)}
              sub="Total Value Locked"
            />

            <StatCard
              testId="apy"
              label="APY"
              value={`${fmtNumber(stats!.apy)}%`}
              sub="Annualized yield"
            />

            <StatCard
              testId="share-balance"
              label="Your Balance"
              value={fmtNumber(stats!.userBalance)}
              sub="Underlying tokens"
            />

            <StatCard
              testId="price-per-share"
              cy="stat-shares"
              rawValue={parseFloat(stats!.userShares)}
              label="Your Shares"
              rawValue={parseFloat(stats!.userShares)}
              decimals={4}
              value={fmtNumber(stats!.userShares)}
              sub={`@ ${stats!.pricePerShare} / share`}
            />
          </div>
        )}

        {!loading && (
          <p className="mt-3 text-sm text-zinc-500">
            Price per share: <AnimatedShareBalance value={stats!.pricePerShare} priceMode />
          </p>
        )}
      </section>

      <VaultCapacityBar />
      <AdminPauseControls isPaused={isPaused} onToggle={refresh} connectedAddress={connectedAddress} />

      {/* ── Search ─────────────────────────────────────────────────────────── */}
      <div className="relative">
        <label htmlFor="vault-search" className="sr-only">
          Search transactions
        </label>
        <input
          id="vault-search"
          ref={searchInputRef}
          type="search"
          placeholder='Search transactions… (press "/" to focus)'
          className={[
            "w-full rounded-lg border border-zinc-200 bg-white px-4 py-2 text-sm",
            "text-zinc-900 placeholder-zinc-400 outline-none",
            "focus:border-zinc-400 focus:ring-2 focus:ring-zinc-200",
            "dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100",
            "dark:placeholder-zinc-500 dark:focus:border-zinc-500 dark:focus:ring-zinc-800",
          ].join(" ")}
        />
      </div>

      {/* ── Wallet and Actions ─────────────────────────────────────────────── */}
      <div className="relative z-0 grid grid-cols-1 gap-6 sm:grid-cols-2">
        <section aria-labelledby="wallet-heading" className="relative z-0">
          <h2
            id="wallet-heading"
            className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-500"
          >
            Wallet
          </h2>

          <WalletConnect />
        </section>

        <section aria-labelledby="actions-heading" className="relative z-0">
          <h2
            id="actions-heading"
            className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-500"
          >
            Actions
            <span className="ml-2 font-normal normal-case text-zinc-400">
              (D = deposit, W = withdraw)
            </span>
          </h2>

          {/*
           * externalModal / onExternalModalClose connect keyboard shortcuts
           * (managed here in VaultDashboard) to the modal inside VaultActions.
           */}
          <VaultActions
            sharePrice={stats?.pricePerShare}
            initialAction={initialAction}
            initialAmount={initialAmount}
            onDeepLinkHandled={onDeepLinkHandled}
            isPaused={isPaused}
            externalModal={shortcutModal}
            onExternalModalClose={() => setShortcutModal(null)}
          />
        </section>
      </div>

      {/* ── Transactions ───────────────────────────────────────────────────── */}
      <section aria-labelledby="tx-heading" className="relative z-50">
        <div className="relative z-0 mb-3 flex items-center justify-between">
          <h2
            id="tx-heading"
            className="text-sm font-semibold uppercase tracking-wide text-zinc-500"
          >
            Recent Transactions
          </h2>

          <button
            data-testid="refresh-btn"
            data-cy="refresh-btn"
            type="button"
            onClick={fetchStats}
            className="relative z-20 touch-manipulation text-xs text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-300"
          >
            ↻ Refresh
          </button>
        </div>

        <div
          data-testid="tx-list"
          className="rounded-xl border border-zinc-200 bg-white px-4 dark:border-zinc-700 dark:bg-zinc-900"
          role="list"
          aria-label="Recent transactions"
        >
          {txs.length === 0 ? (
            <EmptyState variant="no-transactions" className="py-4" />
          ) : (
            transactions.map((transaction) => (
              <div key={transaction.id} role="listitem">
                <TxRow tx={transaction} />
              </div>
            ))
          )}
        </div>
      </section>
    </main>
  );
}
