"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import AdminPauseControls from "./AdminPauseControls";
import { EmptyState } from "./EmptyState";
import { ExplorerMenu } from "./ExplorerMenu";
import { FinancialValue } from "./FinancialValue";
import { KeyboardShortcutHelp } from "./KeyboardShortcutHelp";
import { PrintPortfolioButton } from "./PrintPortfolioButton";
import VaultActions from "./VaultActions";
import VaultPauseBanner from "./VaultPauseBanner";
import { VaultCapacityBar } from "./VaultCapacityBar";
import WalletConnect from "./WalletConnect";
import {
  useKeyboardShortcuts,
  type ShortcutAction,
} from "@/lib/useKeyboardShortcuts";
import type { DeepLinkAction } from "@/lib/useDeepLink";
import { useVaultPause } from "@/lib/useVaultPause";
import { useAnimatedNumber } from "@/lib/useAnimatedNumber";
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

interface VaultDashboardProps {
  initialAction?: DeepLinkAction | null;
  initialAmount?: string | null;
  onDeepLinkHandled?: () => void;
}

type ShortcutModal = "deposit" | "withdraw" | null;

function StatCard({
  label,
  value,
  rawValue,
  decimals,
  suffix,
  sub,
  testId,
  dataCy,
}: {
  label: string;
  value: string;
  rawValue?: number;
  decimals?: number;
  suffix?: string;
  sub?: string;
  testId?: string;
  dataCy?: string;
}) {
  const animatedValue = useAnimatedNumber(rawValue ?? 0, { decimals });
  const displayValue =
    rawValue !== undefined ? `${animatedValue}${suffix ?? ""}` : value;

  return (
    <div
      data-testid={testId}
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
  const sentiment = {
    deposit: "positive",
    withdraw: "negative",
    harvest: "warning",
  } as const;
  const icon = { deposit: "↓", withdraw: "↑", harvest: "⚡" } as const;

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
          <p className="font-mono text-xs text-zinc-400">
            {new Date(tx.timestamp).toLocaleString()}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-3 text-right">
        <p className="font-mono text-sm font-semibold text-zinc-800 dark:text-zinc-200">
          {tx.amount}
        </p>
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

function formatNumber(value: string): string {
  const number = Number.parseFloat(value);
  return Number.isNaN(number)
    ? value
    : number.toLocaleString(undefined, { maximumFractionDigits: 4 });
}

function numericValue(value: string): number | undefined {
  const number = Number.parseFloat(value.replaceAll(",", ""));
  return Number.isFinite(number) ? number : undefined;
}

export default function VaultDashboard({
  initialAction = null,
  initialAmount = null,
  onDeepLinkHandled,
}: VaultDashboardProps) {
  const [stats, setStats] = useState<VaultStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [liveMessage, setLiveMessage] = useState("");
  const [search, setSearch] = useState("");
  const [shortcutModal, setShortcutModal] = useState<ShortcutModal>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [shortcutsEnabled, setShortcutsEnabled] = useState(true);
  const { connected, address: connectedAddress } = useWalletStore();
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const router = useRouter();
  const { isPaused, refresh: refreshPauseState } = useVaultPause();

  const fetchStats = useCallback(async () => {
    const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "";
    try {
      const [assetsResponse, apyResponse] = await Promise.all([
        fetch(`${apiUrl}/api/vault/total_assets`),
        fetch(`${apiUrl}/api/vault/apy`),
      ]);
      const assets = assetsResponse.ok ? await assetsResponse.json() : {};
      const apy = apyResponse.ok ? await apyResponse.json() : {};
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
    void fetchStats();
  }, [fetchStats]);

  useEffect(() => {
    const wsUrl =
      process.env.NEXT_PUBLIC_WS_URL ??
      (typeof window !== "undefined"
        ? `ws://${window.location.host}/api/ws/vault`
        : null);
    if (!wsUrl) return;

    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
    let disposed = false;
    const connect = () => {
      if (disposed) return;
      const socket = new WebSocket(wsUrl);
      socketRef.current = socket;
      socket.onmessage = (event) => {
        try {
          const message = JSON.parse(String(event.data)) as {
            type?: string;
            tvl?: string;
            apy?: string;
          };
          if (message.type !== "vault_update") return;
          setStats((current) =>
            current
              ? {
                  ...current,
                  tvl: message.tvl ?? current.tvl,
                  apy: message.apy ?? current.apy,
                }
              : current,
          );
          setLiveMessage("Balance updated");
          window.setTimeout(() => setLiveMessage(""), 3000);
        } catch {
          // Ignore malformed WebSocket messages.
        }
      };
      socket.onclose = () => {
        if (!disposed) reconnectTimer = setTimeout(connect, 5000);
      };
    };
    connect();

    return () => {
      disposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      socketRef.current?.close();
    };
  }, []);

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

  return (
    <main
      data-print="portfolio-root"
      className="relative z-0 mx-auto flex w-full max-w-4xl flex-col gap-8 px-4 py-8"
    >
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {liveMessage}
      </div>

      <KeyboardShortcutHelp
        isOpen={helpOpen}
        onClose={() => setHelpOpen(false)}
        shortcuts={shortcuts}
      />

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            Vault Dashboard
          </h1>
          <p className="text-sm text-zinc-500">
            Real-time overview of your Aura vault positions.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <PrintPortfolioButton />
          <button
            type="button"
            onClick={() => setHelpOpen(true)}
            className="rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-700 dark:border-zinc-700 dark:text-zinc-400"
            aria-label="Show keyboard shortcuts (press ?)"
            title="Keyboard shortcuts (?)"
          >
            <kbd className="font-mono">?</kbd> Shortcuts
          </button>
        </div>
      </header>

      <VaultPauseBanner isPaused={isPaused} />
      <VaultCapacityBar />

      {connected && (
        <section data-testid="portfolio-section" data-cy="portfolio-section" aria-label="Portfolio">
          {loading || !stats ? (
            <div
              className="grid grid-cols-2 gap-4 sm:grid-cols-4"
              aria-busy="true"
              aria-label="Loading vault statistics"
            >
              {Array.from({ length: 4 }, (_, index) => (
                <div
                  key={index}
                  className="h-24 animate-pulse rounded-xl border border-zinc-200 bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800"
                />
              ))}
            </div>
          ) : (
            <div
              className="grid grid-cols-2 gap-4 sm:grid-cols-4"
              role="region"
              aria-label="Vault statistics"
            >
              <div data-cy="stat-tvl">
                <StatCard
                  testId="total-assets"
                  dataCy="total-assets"
                  label="TVL"
                  value={formatNumber(stats.tvl)}
                  rawValue={numericValue(stats.tvl)}
                  decimals={2}
                  sub="Total Value Locked"
                />
              </div>
              <StatCard
                testId="apy"
                dataCy="stat-apy"
                label="APY"
                value={`${formatNumber(stats.apy)}%`}
                rawValue={numericValue(stats.apy)}
                decimals={2}
                suffix="%"
                sub="Annualized yield"
              />
              <StatCard
                testId="share-balance"
                dataCy="share-balance"
                label="Your Balance"
                value={formatNumber(stats.userBalance)}
                rawValue={numericValue(stats.userBalance)}
                decimals={4}
                sub="Underlying tokens"
              />
              <StatCard
                testId="price-per-share"
                label="Your Shares"
                value={formatNumber(stats.userShares)}
                rawValue={numericValue(stats.userShares)}
                decimals={4}
                sub={`@ ${stats.pricePerShare} / share`}
              />
            </div>
          )}
          {!loading && stats && (
            <p data-cy="price-per-share" className="mt-3 text-sm text-zinc-500">
              Price per share: {stats.pricePerShare}
            </p>
          )}
        </section>
      )}

      <section className="grid grid-cols-1 gap-6 sm:grid-cols-2">
        <div>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-500">
            Wallet
          </h2>
          <WalletConnect testSelectors />
        </div>
        <div>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-500">
            Actions
            <span className="ml-2 font-normal normal-case text-zinc-400">
              (D = deposit, W = withdraw)
            </span>
          </h2>
          <VaultActions
            externalModal={shortcutModal}
            onExternalModalClose={() => setShortcutModal(null)}
            initialAction={initialAction}
            initialAmount={initialAmount}
            onDeepLinkHandled={onDeepLinkHandled}
            isPaused={isPaused}
          />
        </div>
      </section>

      <AdminPauseControls
        isPaused={isPaused}
        connectedAddress={connectedAddress}
        onToggle={() => void refreshPauseState()}
      />

      <section aria-labelledby="tx-heading">
        <div className="mb-3 flex items-center justify-between">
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
            onClick={() => void fetchStats()}
            className="text-xs text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-300"
          >
            ↻ Refresh
          </button>
        </div>
        <label htmlFor="vault-search" className="sr-only">
          Search transactions
        </label>
        <input
          id="vault-search"
          ref={searchInputRef}
          type="search"
          value={search}
          onChange={(event) => setSearch(event.currentTarget.value)}
          placeholder='Search transactions… (press "/" to focus)'
          className="mb-3 w-full rounded-lg border border-zinc-200 bg-white px-4 py-2 text-sm text-zinc-900 outline-none placeholder:text-zinc-400 focus:border-zinc-400 focus:ring-2 focus:ring-zinc-200 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
        />
        <div
          data-testid="tx-list"
          className="rounded-xl border border-zinc-200 bg-white px-4 dark:border-zinc-700 dark:bg-zinc-900"
          role="list"
          aria-label="Recent transactions"
        >
          {transactions.length === 0 ? (
            <EmptyState
              variant="no-transactions"
              title="No matching transactions"
              className="py-4"
            />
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
