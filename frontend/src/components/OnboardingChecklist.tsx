"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { CheckCircle, ChevronDown, ChevronUp, Circle, X } from "lucide-react";
import { useWalletStore } from "@/lib/walletStore";

export type ChecklistItemId = "connect_wallet" | "view_dashboard" | "make_first_deposit" | "earn_first_yield";

interface ChecklistItem {
  id: ChecklistItemId;
  label: string;
  description: string;
}

const ITEMS: ChecklistItem[] = [
  { id: "connect_wallet", label: "Connect Wallet", description: "Link your Stellar wallet to get started." },
  { id: "view_dashboard", label: "View Dashboard", description: "Explore your vault position and stats." },
  { id: "make_first_deposit", label: "Make First Deposit", description: "Deposit tokens to receive vault shares." },
  { id: "earn_first_yield", label: "Earn First Yield", description: "Let your shares accrue yield over time." },
];

interface OnboardingContextValue {
  markComplete: (id: ChecklistItemId) => void;
}

const OnboardingContext = createContext<OnboardingContextValue | null>(null);

export function useOnboarding(): OnboardingContextValue {
  const context = useContext(OnboardingContext);
  if (!context) throw new Error("useOnboarding must be used within OnboardingProvider");
  return context;
}

function keyFor(address: string | null): string {
  return `aura_onboarding_${address ?? "anonymous"}`;
}

function Checklist({ address, children }: { address: string | null; children?: ReactNode }) {
  const [completed, setCompleted] = useState<Set<ChecklistItemId>>(() => new Set());
  const [dismissed, setDismissed] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    try {
      const key = keyFor(address);
      const saved = JSON.parse(localStorage.getItem(key) ?? "[]") as ChecklistItemId[];
      setCompleted(new Set(saved.filter((id) => ITEMS.some((item) => item.id === id))));
      setDismissed(localStorage.getItem(`${key}_dismissed`) === "true");
    } catch {
      setCompleted(new Set());
      setDismissed(false);
    }
    setMounted(true);
  }, [address]);

  const markComplete = useCallback((id: ChecklistItemId) => {
    setCompleted((previous) => {
      if (previous.has(id)) return previous;
      const next = new Set(previous).add(id);
      try { localStorage.setItem(keyFor(address), JSON.stringify([...next])); } catch { /* Storage may be unavailable. */ }
      return next;
    });
  }, [address]);

  const contextValue = useMemo(() => ({ markComplete }), [markComplete]);
  const dismiss = () => {
    setDismissed(true);
    try { localStorage.setItem(`${keyFor(address)}_dismissed`, "true"); } catch { /* Storage may be unavailable. */ }
  };
  const count = completed.size;
  const done = count === ITEMS.length;

  return (
    <OnboardingContext.Provider value={contextValue}>
      {children}
      {mounted && !dismissed && <div role="complementary" aria-label="Onboarding checklist" data-cy="onboarding-checklist" className="fixed bottom-6 right-6 z-40 w-72 rounded-2xl border border-zinc-200 bg-white shadow-xl dark:border-zinc-700 dark:bg-zinc-900">
        <div className="flex items-center justify-between border-b border-zinc-100 px-4 py-3 dark:border-zinc-800">
          <div><h2 className="text-sm font-semibold">Getting started</h2><p className="text-xs text-zinc-500">{count} of {ITEMS.length} complete</p></div>
          <div className="flex gap-1"><button type="button" aria-label={collapsed ? "Expand checklist" : "Collapse checklist"} onClick={() => setCollapsed((value) => !value)} className="rounded p-1">{collapsed ? <ChevronUp size={16} /> : <ChevronDown size={16} />}</button>{done && <button type="button" aria-label="Dismiss checklist" data-cy="onboarding-dismiss" onClick={dismiss} className="rounded p-1"><X size={16} /></button>}</div>
        </div>
        {!collapsed && <><div className="mx-4 mt-3 h-1.5 overflow-hidden rounded bg-zinc-100 dark:bg-zinc-800"><div className="h-full bg-emerald-500 transition-all" style={{ width: `${(count / ITEMS.length) * 100}%` }} /></div><ul className="space-y-1 p-3">{ITEMS.map((item) => <li key={item.id} data-cy={`checklist-item-${item.id}`} className="flex items-start gap-2 rounded-lg px-2 py-2"><span className="mt-0.5">{completed.has(item.id) ? <CheckCircle size={16} className="text-emerald-600" /> : <Circle size={16} className="text-zinc-400" />}</span><div><p className={`text-xs font-medium ${completed.has(item.id) ? "line-through text-zinc-400" : ""}`}>{item.label}</p><p className="text-[11px] text-zinc-500">{item.description}</p></div></li>)}</ul>{done && <p className="mx-4 mb-4 rounded-xl bg-emerald-50 px-3 py-2 text-center text-sm font-semibold text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400">🎉 You&apos;re all set!</p>}</>}
      </div>}
      {/** Context spans all app descendants, regardless of checklist visibility. */}
    </OnboardingContext.Provider>
  );
}

export function OnboardingProvider({ children }: { children: ReactNode }) {
  const address = useWalletStore((state) => state.connected ? state.address : null);
  return <Checklist address={address}>{children}</Checklist>;
}

export function OnboardingChecklist({ children, walletAddress }: { children?: ReactNode; walletAddress?: string | null }) {
  const storeAddress = useWalletStore((state) => state.connected ? state.address : null);
  return <Checklist address={walletAddress === undefined ? storeAddress : walletAddress}>{children}</Checklist>;
}
