"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useWalletStore } from "@/lib/walletStore";

const API = process.env.NEXT_PUBLIC_API_URL ?? "";
const DEFAULT_PAGE_SIZE = 25;

type DateRangePreset = "7d" | "30d" | "90d" | "custom";
type SortField = "date" | "amount" | "type";
type SortOrder = "asc" | "desc";

interface HistoryEvent {
  id: number;
  event_type: string;
  address: string;
  amount: string;
  shares: string | null;
  tx_hash: string;
  timestamp: string;
}

interface HistoryResponse {
  data?: {
    items?: HistoryEvent[];
    pagination?: {
      page: number;
      pageSize: number;
      total: number;
      totalPages: number;
    };
  };
}

function getPresetDates(preset: DateRangePreset): { startDate: string; endDate: string } {
  if (preset === "custom") return { startDate: "", endDate: "" };
  const days = preset === "7d" ? 7 : preset === "30d" ? 30 : 90;
  const end = new Date();
  const start = new Date(end.getTime() - days * 24 * 60 * 60 * 1000);
  return {
    startDate: start.toISOString(),
    endDate: end.toISOString(),
  };
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function truncateHash(hash: string): string {
  if (hash.length <= 14) return hash;
  return `${hash.slice(0, 6)}…${hash.slice(-6)}`;
}

function explorerTxUrl(hash: string, network: string): string {
  const net = network === "mainnet" ? "public" : "testnet";
  return `https://stellar.expert/explorer/${net}/tx/${encodeURIComponent(hash)}`;
}

function escapeCsv(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export default function HistoryPage() {
  const address = useWalletStore((state) => state.address);
  const network = useWalletStore((state) => state.network);

  const [items, setItems] = useState<HistoryEvent[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);

  const [preset, setPreset] = useState<DateRangePreset>("30d");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");

  const [sortBy, setSortBy] = useState<SortField>("date");
  const [sortOrder, setSortOrder] = useState<SortOrder>("desc");

  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");

  const getActiveDateRange = useCallback(() => {
    if (preset === "custom") {
      return {
        startDate: customStart ? new Date(customStart).toISOString() : "",
        endDate: customEnd ? new Date(`${customEnd}T23:59:59.999Z`).toISOString() : "",
      };
    }
    return getPresetDates(preset);
  }, [preset, customStart, customEnd]);

  const buildQueryParams = useCallback(
    (targetPage: number, targetPageSize: number) => {
      const params = new URLSearchParams();
      if (address) params.set("address", address);
      params.set("page", String(targetPage));
      params.set("pageSize", String(targetPageSize));
      params.set("sortBy", sortBy);
      params.set("sortOrder", sortOrder);
      const { startDate, endDate } = getActiveDateRange();
      if (startDate) params.set("startDate", startDate);
      if (endDate) params.set("endDate", endDate);
      return params.toString();
    },
    [address, sortBy, sortOrder, getActiveDateRange],
  );

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");

    fetch(`${API}/api/v1/vault/history?${buildQueryParams(page, DEFAULT_PAGE_SIZE)}`, {
      cache: "no-store",
    })
      .then(async (res) => {
        if (!res.ok) throw new Error("Failed to load transaction history.");
        return (await res.json()) as HistoryResponse;
      })
      .then((json) => {
        if (!active) return;
        setItems(json.data?.items ?? []);
        setTotal(json.data?.pagination?.total ?? 0);
        setTotalPages(json.data?.pagination?.totalPages ?? 1);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Could not load transaction history.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [buildQueryParams, page]);

  const handleSort = (field: SortField) => {
    setPage(1);
    if (sortBy === field) {
      setSortOrder((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(field);
      setSortOrder("desc");
    }
  };

  const handlePresetChange = (nextPreset: DateRangePreset) => {
    setPreset(nextPreset);
    setPage(1);
  };

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      const allRows: HistoryEvent[] = [];
      let currentPage = 1;
      let pages = 1;

      do {
        const res = await fetch(`${API}/api/v1/vault/history?${buildQueryParams(currentPage, 100)}`, {
          cache: "no-store",
        });
        if (!res.ok) throw new Error("Failed to export CSV.");
        const json = (await res.json()) as HistoryResponse;
        allRows.push(...(json.data?.items ?? []));
        pages = json.data?.pagination?.totalPages ?? 1;
        currentPage += 1;
      } while (currentPage <= pages);

      const header = ["Date", "Type", "Amount", "Shares", "TX Hash"];
      const lines = [
        header.join(","),
        ...allRows.map((row) =>
          [
            escapeCsv(row.timestamp),
            escapeCsv(row.event_type),
            escapeCsv(row.amount),
            escapeCsv(row.shares ?? ""),
            escapeCsv(row.tx_hash),
          ].join(","),
        ),
      ];

      const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `vault-history-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to export CSV.");
    } finally {
      setExporting(false);
    }
  };

  const sortIndicator = (field: SortField) => {
    if (sortBy !== field) return "↕";
    return sortOrder === "asc" ? "↑" : "↓";
  };

  return (
    <main className="page-transition mx-auto w-full max-w-7xl space-y-6 px-4 py-8 sm:px-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
            Transaction History
          </h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Review past deposits, withdrawals, and harvests{address ? ` for ${truncateHash(address)}` : ""}.
          </p>
        </div>
        <button
          type="button"
          onClick={handleExportCsv}
          disabled={exporting || total === 0}
          className="inline-flex items-center justify-center rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
        >
          {exporting ? "Exporting…" : "Export CSV"}
        </button>
      </div>

      {/* Date Range Filters */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <span className="mr-2 text-sm font-medium text-zinc-700 dark:text-zinc-300">Date range:</span>
        {(["7d", "30d", "90d", "custom"] as const).map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => handlePresetChange(option)}
            className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${
              preset === option
                ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700"
            }`}
          >
            {option === "custom" ? "Custom" : `Last ${option}`}
          </button>
        ))}

        {preset === "custom" && (
          <div className="mt-2 flex w-full flex-wrap items-center gap-2 sm:mt-0 sm:w-auto sm:pl-2">
            <input
              type="date"
              aria-label="Start date"
              value={customStart}
              onChange={(e) => {
                setCustomStart(e.target.value);
                setPage(1);
              }}
              className="rounded-md border border-zinc-300 bg-transparent px-2.5 py-1 text-sm dark:border-zinc-700"
            />
            <span className="text-sm text-zinc-500">to</span>
            <input
              type="date"
              aria-label="End date"
              value={customEnd}
              onChange={(e) => {
                setCustomEnd(e.target.value);
                setPage(1);
              }}
              className="rounded-md border border-zinc-300 bg-transparent px-2.5 py-1 text-sm dark:border-zinc-700"
            />
          </div>
        )}
      </div>

      {error && (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
          {error}
        </p>
      )}

      {loading ? (
        <div role="status" className="rounded-xl border border-zinc-200 bg-white p-8 text-center text-sm text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900">
          Loading transaction history…
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-300 bg-white p-10 text-center dark:border-zinc-700 dark:bg-zinc-900">
          <h2 className="text-base font-medium text-zinc-900 dark:text-zinc-100">No transaction history found</h2>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            There are no deposits, withdrawals, or harvests matching your current filter.
          </p>
          <Link
            href="/deposit"
            className="mt-4 inline-flex items-center rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
          >
            Make a Deposit
          </Link>
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden overflow-x-auto rounded-xl border border-zinc-200 bg-white md:block dark:border-zinc-800 dark:bg-zinc-900">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-xs uppercase text-zinc-600 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400">
                <tr>
                  <th className="px-4 py-3">
                    <button type="button" onClick={() => handleSort("date")} className="inline-flex items-center gap-1 font-semibold">
                      Date <span>{sortIndicator("date")}</span>
                    </button>
                  </th>
                  <th className="px-4 py-3">
                    <button type="button" onClick={() => handleSort("type")} className="inline-flex items-center gap-1 font-semibold">
                      Type <span>{sortIndicator("type")}</span>
                    </button>
                  </th>
                  <th className="px-4 py-3">
                    <button type="button" onClick={() => handleSort("amount")} className="inline-flex items-center gap-1 font-semibold">
                      Amount <span>{sortIndicator("amount")}</span>
                    </button>
                  </th>
                  <th className="px-4 py-3 font-semibold">Shares</th>
                  <th className="px-4 py-3 font-semibold">TX Hash</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {items.map((item) => (
                  <tr key={item.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/50">
                    <td className="whitespace-nowrap px-4 py-3 text-zinc-700 dark:text-zinc-300">
                      {formatDate(item.timestamp)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 capitalize text-zinc-900 dark:text-zinc-100">
                      {item.event_type}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-zinc-900 dark:text-zinc-100">
                      {item.amount}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-zinc-600 dark:text-zinc-400">
                      {item.shares ?? "—"}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono">
                      <a
                        href={explorerTxUrl(item.tx_hash, network)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-blue-600 hover:underline dark:text-blue-400"
                      >
                        {truncateHash(item.tx_hash)}
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Stacked Cards */}
          <div className="space-y-3 md:hidden">
            {items.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-zinc-200 bg-white p-4 text-sm dark:border-zinc-800 dark:bg-zinc-900"
              >
                <div className="flex items-center justify-between">
                  <span className="font-medium capitalize text-zinc-900 dark:text-zinc-100">
                    {item.event_type}
                  </span>
                  <span className="text-xs text-zinc-500">{formatDate(item.timestamp)}</span>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <span className="text-zinc-500">Amount: </span>
                    <span className="font-mono text-zinc-900 dark:text-zinc-100">{item.amount}</span>
                  </div>
                  <div>
                    <span className="text-zinc-500">Shares: </span>
                    <span className="font-mono text-zinc-700 dark:text-zinc-300">{item.shares ?? "—"}</span>
                  </div>
                </div>
                <div className="mt-2 text-xs">
                  <span className="text-zinc-500">TX: </span>
                  <a
                    href={explorerTxUrl(item.tx_hash, network)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-mono text-blue-600 hover:underline dark:text-blue-400"
                  >
                    {truncateHash(item.tx_hash)}
                  </a>
                </div>
              </div>
            ))}
          </div>

          {/* Pagination */}
          <div className="flex items-center justify-between text-sm text-zinc-600 dark:text-zinc-400">
            <span>
              Page {page} of {totalPages} ({total} total)
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1}
                className="rounded-md border border-zinc-300 px-3 py-1.5 font-medium disabled:opacity-40 dark:border-zinc-700"
              >
                Previous
              </button>
              <button
                type="button"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={page >= totalPages}
                className="rounded-md border border-zinc-300 px-3 py-1.5 font-medium disabled:opacity-40 dark:border-zinc-700"
              >
                Next
              </button>
            </div>
          </div>
        </>
      )}
    </main>
  );
}
