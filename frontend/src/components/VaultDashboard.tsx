"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  useKeyboardShortcuts,
  type ShortcutAction,
} from "@/lib/useKeyboardShortcuts";
import { KeyboardShortcutHelp } from "./KeyboardShortcutHelp";
import type { DeepLinkAction } from "@/lib/useDeepLink";
import { ExplorerMenu } from "./ExplorerMenu";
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

function StatCard({
  label,
  value,
  rawValue,
  decimals,
  suffix,
  sub,
  "data-cy": dataCy,
}: {
  label: string;
  value: string;
  rawValue?: number;
  decimals?: number;
  suffix?: string;
  sub?: string;
  "data-cy"?: string;
}) {
  const animatedValue = useAnimatedNumber(rawValue ?? 0, { decimals });
  const displayValue =
    rawValue !== undefined ? `${animatedValue}${suffix ?? ""}` : value;

  return (
    <div
      data-cy={dataCy}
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
    <div className="flex items-center justify-between py-2.5 border-b border-zinc-100 dark:border-zinc-800 last:border-0">
      <div className="flex items-center gap-3">
        <span aria-hidden="true">
          <FinancialValue
            value={iconMap[tx.type]}
            sentiment={sentimentMap[tx.type]}
            className="text-lg"
          />
        </span>
        <div>
          <p className="text-sm font-medium capitalize text-zinc-800 dark:text-zinc-200">
            {tx.type}
          </p>
          <p className="font-mono text-xs text-zinc-400">
            {new Date(tx.timestamp).toISOString()}
          </p>
        </div>
      </div>
      <div className="text-right">
        <p className="font-mono text-sm font-semibold text-zinc-800 dark:text-zinc-200">
          {tx.amount}
        </p>
        <ExplorerMenu type="tx" value={tx.hash} />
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

type DashboardProps = {
  initialAction?: DeepLinkAction | null;
  initialAmount?: string | null;
  onDeepLinkHandled?: () => void;
};

export default function VaultDashboard(props: DashboardProps) {
  return (
    <OnboardingChecklist>
      <DashboardContent {...props} />
    </OnboardingChecklist>
  );
}

function DashboardContent({
  initialAction,
  initialAmount,
  onDeepLinkHandled,
}: DashboardProps) {
  const [shortcutModal, setShortcutModal] = useState<DeepLinkAction | null>(
    null,
  );
  const [helpOpen, setHelpOpen] = useState(false);
  const [connectedAddress, setConnectedAddress] = useState<string | null>(null);
  // Vault pause state — single source of truth for the entire dashboard.
  const { isPaused, refresh: refreshPauseState } = useVaultPause();
  // Read connected wallet address from localStorage (set by WalletConnect).
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const raw = localStorage.getItem("walletState");
      if (raw) {
        const parsed = JSON.parse(raw) as { address?: string };
        if (parsed?.address) setConnectedAddress(parsed.address);
      }
    } catch {
      // ignore
    }
  }, []);
  // ── Keyboard shortcut definitions ─────────────────────────────────────────
  const router = useRouter();
  const [shortcutsEnabledByPref, setShortcutsEnabledByPref] = useState(true);

  useEffect(() => {
    try {
      const stored = localStorage.getItem("aura_settings");
      if (stored) {
        const parsed = JSON.parse(stored);
        if (typeof parsed.keyboardShortcutsEnabled === "boolean") {
          setShortcutsEnabledByPref(parsed.keyboardShortcutsEnabled);
        }
      }
    } catch {
      // Ignore malformed settings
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
        key: "h",
        label: "Navigate to transaction history",
        handler: () => router.push("/transactions"),
      },
      {
        key: "l",
        label: "Navigate to leaderboard",
        handler: () => router.push("/leaderboard"),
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

  // Close any open modal on Escape even when other shortcuts are suppressed
  useEffect(() => {
    if (!shortcutModal && !helpOpen) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setHelpOpen(false);
        setShortcutModal(null);
      }
    };
    document.addEventListener("keydown", onEsc);
    return () => document.removeEventListener("keydown", onEsc);
  }, [shortcutModal, helpOpen]);

  // Disable all shortcuts while any modal (including the help dialog) is open
  // or when disabled in user preferences.
  const shortcutsDisabled =
    !shortcutsEnabledByPref || helpOpen || shortcutModal !== null;
  useKeyboardShortcuts(shortcuts, { disabled: shortcutsDisabled });

  const [stats, setStats] = useState<VaultStats | null>(null);
  const [txs] = useState<Transaction[]>(MOCK_TXS);
  const [loading, setLoading] = useState(true);
  const [liveMsg, setLiveMsg] = useState("");
  const wsRef = useRef<WebSocket | null>(null);
  const { markComplete } = useOnboarding();

  // Mark "view_dashboard" milestone when dashboard is first viewed
  useEffect(() => {
    markComplete("view_dashboard");
  }, [markComplete]);

  const fetchStats = useCallback(async () => {
    try {
      const [assetsRes, apyRes] = await Promise.all([
        fetch("/api/vault/total_assets"),
        fetch("/api/vault/apy"),
      ]);
      const assets = assetsRes.ok ? await assetsRes.json() : { total: "0" };
      const apyData = apyRes.ok ? await apyRes.json() : { apy: "0" };
      setStats({
        tvl: assets.total ?? "0",
        apy: apyData.apy ?? "0",
        userBalance: assets.userBalance ?? "—",
        userShares: assets.userShares ?? "—",
        pricePerShare: assets.pricePerShare ?? "1.0000",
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

  // Initial load
  useEffect(() => {
    fetchStats();
  }, [fetchStats]);

  // WebSocket for real-time balance updates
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
            setTimeout(() => setLiveMsg(""), 3000);
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        reconnectTimer = setTimeout(connect, 5000);
      };
    }

    connect();
    return () => {
      ws.onclose = null;
      ws.close();
      clearTimeout(reconnectTimer);
    };
  }, []);

  const fmtNumber = (val: string) => {
    const n = parseFloat(val);
    if (isNaN(n)) return val;
    return n.toLocaleString(undefined, { maximumFractionDigits: 4 });
  };

  return (
    <main className="w-full max-w-4xl mx-auto px-4 py-8 flex flex-col gap-8">
      {/* Live region for screen readers */}
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="sr-only"
      >
        {liveMsg}
      </div>

      <KeyboardShortcutHelp
        isOpen={helpOpen}
        onClose={() => setHelpOpen(false)}
        shortcuts={shortcuts}
      />
      <VaultPauseBanner isPaused={isPaused} />
      <div className="flex gap-3">
        <PrintPortfolioButton />
        <button type="button" onClick={() => setHelpOpen(true)}>
          Keyboard shortcuts (?)
        </button>
      </div>
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
          Vault Dashboard
        </h1>
        <p className="text-sm text-zinc-500">
          Real-time overview of your Aura vault positions.
        </p>
      </div>

      {/* Metric cards */}
      {loading ? (
        <div
          className="grid grid-cols-2 gap-4 sm:grid-cols-4"
          aria-busy="true"
          aria-label="Loading vault statistics"
        >
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="h-24 rounded-xl border border-zinc-200 bg-zinc-100 animate-pulse dark:border-zinc-700 dark:bg-zinc-800"
            />
          ))}
        </div>
      ) : (
        <div
          className="grid grid-cols-2 gap-4 sm:grid-cols-4"
          role="region"
          aria-label="Vault statistics"
        >
          <StatCard
            data-cy="stat-tvl"
            label="TVL"
            value={fmtNumber(stats!.tvl)}
            rawValue={parseFloat(stats!.tvl)}
            decimals={4}
            sub="Total Value Locked"
          />
          <StatCard
            data-cy="stat-apy"
            label="APY"
            value={`${fmtNumber(stats!.apy)}%`}
            rawValue={parseFloat(stats!.apy)}
            decimals={2}
            suffix="%"
            sub="Annualized yield"
          />
          <StatCard
            data-cy="stat-balance"
            label="Your Balance"
            value={fmtNumber(stats!.userBalance)}
            rawValue={parseFloat(stats!.userBalance)}
            decimals={4}
            sub="Underlying tokens"
          />
          <div
            data-cy="stat-shares"
            className="flex flex-col gap-1 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-700 dark:bg-zinc-900"
          >
            <span className="text-xs font-medium uppercase tracking-wide text-zinc-500">
              Your Shares
            </span>
            <AnimatedShareBalance
              value={fmtNumber(stats!.userShares)}
              className="font-mono text-2xl font-semibold text-zinc-900 dark:text-zinc-50"
            />
            <span className="text-xs text-zinc-400">
              <AnimatedShareBalance
                value={stats!.pricePerShare}
                className="font-mono"
                priceMode
              />
              {" / share"}
            </span>
          </div>
        </div>
      )}

      {/* Vault Capacity Bar — Issue #1005: only visible when tvl_cap is set */}
      <VaultCapacityBar />

      {/* Wallet + Actions row */}
      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
        <section aria-labelledby="wallet-heading">
          <h2
            id="wallet-heading"
            className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-500"
          >
            Wallet
          </h2>
          <WalletConnect />
        </section>

        <section aria-labelledby="actions-heading">
          <h2
            id="actions-heading"
            className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-500"
          >
            Actions
          </h2>
          <VaultActions
            sharePrice={stats?.pricePerShare}
            externalModal={shortcutModal}
            onExternalModalClose={() => setShortcutModal(null)}
            initialAction={initialAction}
            initialAmount={initialAmount}
            onDeepLinkHandled={onDeepLinkHandled}
            isPaused={isPaused}
          />
          <AdminPauseControls
            connectedAddress={connectedAddress}
            isPaused={isPaused}
            onToggle={refreshPauseState}
          />
        </section>
      </div>

      {/* Recent transactions */}
      <section aria-labelledby="tx-heading">
        <div className="flex items-center justify-between mb-3">
          <h2
            id="tx-heading"
            className="text-sm font-semibold uppercase tracking-wide text-zinc-500"
          >
            Recent Transactions
          </h2>
          <button
            data-cy="refresh-stats-btn"
            onClick={fetchStats}
            className="text-xs text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-300"
            aria-label="Refresh vault statistics"
          >
            ↻ Refresh
          </button>
        </div>
        <div
          data-cy="tx-list"
          className="rounded-xl border border-zinc-200 bg-white px-4 dark:border-zinc-700 dark:bg-zinc-900"
          role="list"
          aria-label="Recent transactions"
        >
          {txs.length === 0 ? (
            <EmptyState variant="no-transactions" className="py-4" />
          ) : (
            txs.map((tx) => (
              <div key={tx.id} role="listitem">
                <TxRow tx={tx} />
              </div>
            ))
          )}
        </div>
      </section>
    </main>
  );
}
