"use client";

import type { useTransactionConfirmation } from "./useTransactionConfirmation";

type Progress = Pick<ReturnType<typeof useTransactionConfirmation>,
  "message" | "reference" | "pending" | "checking" | "check">;

export default function TransactionProgress({ progress }: { progress: Progress }) {
  return (
    <div className="mb-5 space-y-3 text-sm">
      <p className="font-semibold">{progress.message}</p>
      {progress.reference && (
        <p>Reference <code className="select-all break-all">{progress.reference}</code></p>
      )}
      {progress.pending && (
        <button
          type="button"
          aria-disabled={progress.checking}
          onClick={() => void progress.check()}
          className="rounded-lg bg-indigo-600 px-3 py-2 font-semibold text-white aria-disabled:opacity-60"
        >
          {progress.checking ? "Checking…" : "Check status"}
        </button>
      )}
    </div>
  );
}
