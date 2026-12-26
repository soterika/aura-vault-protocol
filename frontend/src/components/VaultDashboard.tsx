"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import WalletConnect from "./WalletConnect";
import VaultActions from "./VaultActions";
import type { DeepLinkAction } from "@/lib/useDeepLink";

interface VaultStats {
  tvl: string;
  apy: string;
  userBalance: string;
  userShares: string;
  pricePerShare: string;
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

function StatCard({
  label,
  value,
  sub,
  testId,
}: {
  label: string;
  value: string;
  sub?: string;
  testId: string;
}) {
  return (
    <div
      data-cy={testId}
      className="flex flex-col gap-1 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-700 dark:bg-zinc-900"
    >
      <span className="text-xs font-medium uppercase tracking-wide text-zinc-500">
        {label}
      </span>
      <span className="font-mono text-2xl font-semibold text-zinc-900 dark:text-zinc-50">
        {value}
      </span>
      {sub && <span className="text-xs text-zinc-400">{sub}</span>}
    </div>
  );
}

function TxRow({ tx }: { tx: Transaction }) {
  const icon = tx.type === "deposit" ? "↓" : tx.type === "withdraw" ? "↑" : "⚡";
  const color =
    tx.type === "deposit"
      ? "text-emerald-600 dark:text-emerald-400"
      : tx.type === "withdraw"
        ? "text-red-500 dark:text-red-400"
        : "text-amber-500 dark:text-amber-400";

  return (
    <div className="flex items-center justify-between border-b border-zinc-100 py-2.5 last:border-0 dark:border-zinc-800">
      <div className="flex items-center gap-3">
        <span className={`text-lg font-bold ${color}`} aria-hidden="true">
          {icon}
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
        <a
          href={`https://stellar.expert/explorer/testnet/tx/${encodeURIComponent(tx.hash)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="font-mono text-xs text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300"
          aria-label={`View transaction ${tx.hash} on explorer`}
        >
          {tx.hash.slice(0, 8)}…
        </a>
      </div>
    </div>
  );
}

const MOCK_TXS: Transaction[] = [
  { id: "1", type: "deposit", amount: "500 USDC", timestamp: 1787688610304, hash: "abc123def456" },
  { id: "2", type: "harvest", amount: "12.5 USDC", timestamp: 1787685010304, hash: "fff999aaa111" },
  { id: "3", type: "withdraw", amount: "100 USDC", timestamp: 1787602210304, hash: "dead1234beef" },
];

export default function VaultDashboard({
  initialAction = null,
  initialAmount = null,
  onDeepLinkHandled,
}: VaultDashboardProps) {
  const [stats, setStats] = useState<VaultStats | null>(null);
  const [txs] = useState(MOCK_TXS);
  const [loading, setLoading] = useState(true);
  const [liveMsg, setLiveMsg] = useState("");
  const [loadError, setLoadError] = useState<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  const fetchStats = useCallback(async () => {
    try {
      const [assetsResponse, apyResponse] = await Promise.all([
        fetch("/api/vault/total_assets"),
        fetch("/api/vault/apy"),
      ]);
      const assets = assetsResponse.ok ? await assetsResponse.json() : { total: "0" };
      const apy = apyResponse.ok ? await apyResponse.json() : { apy: "0" };
      setStats({
        tvl: assets.total ?? "0",
        apy: apy.apy ?? "0",
        userBalance: assets.userBalance ?? "—",
        userShares: assets.userShares ?? "—",
        pricePerShare: assets.pricePerShare ?? "1.0000",
      });
      setLoadError(null);
    } catch {
      setStats({
        tvl: "—",
        apy: "—",
        userBalance: "—",
        userShares: "—",
        pricePerShare: "—",
      });
      setLoadError("Unable to load vault statistics. Please try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchStats();
  }, [fetchStats]);

  useEffect(() => {
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl =
      process.env.NEXT_PUBLIC_WS_URL ?? `${protocol}//${window.location.host}/api/ws/vault`;
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
    let closed = false;

    const connect = () => {
      if (closed) return;
      const socket = new WebSocket(wsUrl);
      wsRef.current = socket;
      socket.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data as string) as {
            type?: string;
            tvl?: string;
            apy?: string;
          };
          if (message.type !== "vault_update") return;
          setStats((previous) =>
            previous
              ? { ...previous, tvl: message.tvl ?? previous.tvl, apy: message.apy ?? previous.apy }
              : previous,
          );
          setLiveMsg("Balance updated");
          window.setTimeout(() => setLiveMsg(""), 3000);
        } catch {
          setLiveMsg("Received an invalid vault update.");
        }
      };
      socket.onclose = () => {
        if (!closed) reconnectTimer = setTimeout(connect, 5000);
      };
    };

    connect();
    return () => {
      closed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, []);

  const formatNumber = (value: string) => {
    const number = Number.parseFloat(value);
    return Number.isNaN(number)
      ? value
      : number.toLocaleString(undefined, { maximumFractionDigits: 4 });
  };

  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-8 px-4 py-8">
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {liveMsg}
      </div>
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
          Vault Dashboard
        </h1>
        <p className="text-sm text-zinc-500">
          Real-time overview of your Aura vault positions.
        </p>
      </div>

      {loadError && (
        <div role="alert" className="text-sm text-red-600 dark:text-red-400">
          {loadError}
          <button type="button" className="ml-2 underline" onClick={() => void fetchStats()}>
            Retry
          </button>
        </div>
      )}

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
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4" role="region" aria-label="Vault statistics">
          <StatCard testId="stat-tvl" label="TVL" value={formatNumber(stats.tvl)} sub="Total Value Locked" />
          <StatCard testId="stat-apy" label="APY" value={`${formatNumber(stats.apy)}%`} sub="Annualized yield" />
          <StatCard testId="stat-balance" label="Your Balance" value={formatNumber(stats.userBalance)} sub="Underlying tokens" />
          <StatCard testId="stat-shares" label="Your Shares" value={formatNumber(stats.userShares)} sub={`@ ${stats.pricePerShare} / share`} />
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
        <section aria-labelledby="wallet-heading">
          <h2 id="wallet-heading" className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-500">
            Wallet
          </h2>
          <WalletConnect />
        </section>
        <section aria-labelledby="actions-heading">
          <h2 id="actions-heading" className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-500">
            Actions
          </h2>
          <VaultActions
            initialAction={initialAction}
            initialAmount={initialAmount}
            onDeepLinkHandled={onDeepLinkHandled}
          />
        </section>
      </div>

      <section aria-labelledby="tx-heading">
        <div className="mb-3 flex items-center justify-between">
          <h2 id="tx-heading" className="text-sm font-semibold uppercase tracking-wide text-zinc-500">
            Recent Transactions
          </h2>
          <button
            data-cy="refresh-stats-btn"
            type="button"
            onClick={() => void fetchStats()}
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
            <p className="py-6 text-center text-sm text-zinc-400">No transactions yet.</p>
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
