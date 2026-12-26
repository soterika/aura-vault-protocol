import { useCallback, useEffect, useRef, useState } from "react";

type Receipt = {
  jobId?: string;
  hash?: string;
  txHash?: string;
  status?: string;
  newShareBalance?: string;
  result?: { txHash?: string };
};

type Phase = "idle" | "sending" | "submitted" | "delayed" | "success" | "error" | "rejected" | "unknown";

const messages = {
  idle: "",
  sending: "Sending transaction. Please wait.",
  submitted: "Submitted. Waiting for confirmation.",
  delayed: "Already submitted. Confirmation is delayed. Do not submit again.",
  success: "Transaction confirmed.",
  error: "Transaction failed. The network confirmed the failure.",
  rejected: "Submission rejected. The request could not be accepted.",
  unknown: "Submission status unknown. Check your history before taking further action.",
};

export function useTransactionConfirmation(onConfirmed: (receipt: Receipt) => void) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [receipt, setReceipt] = useState<Receipt>({});
  const [checking, setChecking] = useState(false);
  const confirmed = useRef(onConfirmed);
  useEffect(() => { confirmed.current = onConfirmed; }, [onConfirmed]);
  const active = useRef<AbortController | null>(null);
  const request = useRef(false);
  const pending = phase === "submitted" || phase === "delayed";
  const reference = receipt.hash ?? receipt.txHash ?? receipt.jobId;

  const reset = useCallback(() => {
    active.current?.abort();
    active.current = null;
    request.current = false;
    setChecking(false);
    setReceipt({});
    setPhase("idle");
  }, []);

  useEffect(() => () => active.current?.abort(), []);

  const accept = useCallback((value: Receipt, initial: boolean) => {
    const status = value.status?.toLowerCase();
    if (value.result?.txHash?.startsWith("synthetic-")) {
      setPhase("unknown");
      return;
    }
    setReceipt((previous) => ({
      ...previous, ...value,
      hash: value.result?.txHash ?? value.hash ?? previous.hash,
    }));
    if (status === "confirmed" || status === "success" || status === "completed") {
      active.current?.abort();
      setPhase("success");
      confirmed.current(value);
    } else if (status === "failed") {
      active.current?.abort();
      setPhase(value.jobId ? "rejected" : "error");
    } else if (initial && !value.jobId && !value.hash && !value.txHash) {
      setPhase("unknown");
    } else if (status === "delayed") {
      setPhase("delayed");
    } else if (initial) {
      setPhase("submitted");
    }
  }, []);

  async function submit(url: string, body: object) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setPhase("sending");
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]),
      });
      const json = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) {
        setPhase(response.status >= 500 || [408, 409].includes(response.status) ? "unknown" : "rejected");
        return;
      }
      accept(json.data ?? json, true);
    } catch {
      if (!controller.signal.aborted) setPhase("unknown");
    }
  }

  const check = useCallback(async () => {
    const signal = active.current?.signal;
    if (!pending || !signal || signal.aborted || !reference || request.current) return;
    request.current = true;
    setChecking(true);
    try {
      const url = receipt.jobId
        ? `/api/vault/job/${encodeURIComponent(receipt.jobId)}`
        : `${process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001"}/api/v1/transactions/${encodeURIComponent(reference)}`;
      const token = receipt.jobId ? localStorage.getItem("aura_access_token") : null;
      const response = await fetch(url, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        cache: "no-store",
        signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
      });
      if (!response.ok) throw new Error();
      const json = await response.json();
      if (!signal.aborted) accept(json.data ?? json, false);
    } catch {
      if (!signal.aborted) setPhase("delayed");
    } finally {
      if (active.current?.signal === signal) {
        request.current = false;
        setChecking(false);
      }
    }
  }, [accept, pending, receipt.jobId, reference]);

  useEffect(() => {
    if (!pending) return;
    const delay = setTimeout(() => setPhase((p) => p === "submitted" ? "delayed" : p), 30000);
    return () => clearTimeout(delay);
  }, [pending]);

  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(() => void check(), 5000);
    return () => clearInterval(timer);
  }, [pending, check]);

  return { phase, message: messages[phase], reference, pending, checking, check, submit, reset };
}
