// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OnboardingChecklist, useOnboarding } from "../OnboardingChecklist";
import VaultActions from "../VaultActions";
import { useWalletStore } from "@/lib/walletStore";

vi.mock("@/lib/useVaultPause", () => ({ useVaultPause: () => ({ isPaused: false }) }));
vi.mock("../TransactionModal", () => ({
  default: ({ onClose }: { onClose: (outcome?: "success" | "error") => void }) => <button data-testid="complete-deposit" onClick={() => onClose("success")}>Complete deposit</button>,
}));

const milestones = ["connect_wallet", "view_dashboard", "make_first_deposit", "earn_first_yield"] as const;

function CompletionControls() {
  const { markComplete } = useOnboarding();
  return <div>{milestones.map((id) => <button key={id} data-testid={id} onClick={() => markComplete(id)}>{id}</button>)}</div>;
}

function mount(node: ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => root.render(node));
  return { host, root };
}

describe("Onboarding checklist completion", () => {
  afterEach(() => {
    localStorage.clear();
    useWalletStore.setState({ address: null, connected: false, network: null });
    document.body.innerHTML = "";
    vi.unstubAllGlobals();
  });

  it("does not offer dismissal until every checklist milestone is complete", () => {
    const { host, root } = mount(<OnboardingChecklist walletAddress="wallet-a"><CompletionControls /></OnboardingChecklist>);
    const dismissSelector = '[data-cy="onboarding-dismiss"]';
    expect(host.querySelector(dismissSelector)).toBeNull();

    for (const id of milestones.slice(0, 3)) {
      act(() => host.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`)!.click());
    }
    expect(host.querySelector(dismissSelector)).toBeNull();
    act(() => host.querySelector<HTMLButtonElement>('[data-testid="earn_first_yield"]')!.click());
    const dismiss = host.querySelector<HTMLButtonElement>(dismissSelector);
    expect(dismiss).not.toBeNull();
    act(() => dismiss!.click());
    expect(host.querySelector('[data-cy="onboarding-checklist"]')).toBeNull();
    act(() => root.unmount());
  });

  it("records deposit completion for the active wallet only after success", async () => {
    useWalletStore.setState({ address: "wallet-success", connected: true, network: "TESTNET" });
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ balance: "100" }) })));
    const { host, root } = mount(<OnboardingChecklist walletAddress="wallet-success"><VaultActions /></OnboardingChecklist>);
    await act(async () => Promise.resolve());
    act(() => host.querySelector<HTMLButtonElement>('[data-cy="open-deposit-modal"]')!.click());
    expect(JSON.parse(localStorage.getItem("aura_onboarding_wallet-success") ?? "[]")).not.toContain("make_first_deposit");
    act(() => host.querySelector<HTMLButtonElement>("[data-testid=complete-deposit]")!.click());
    expect(JSON.parse(localStorage.getItem("aura_onboarding_wallet-success") ?? "[]")).toContain("make_first_deposit");
    act(() => root.unmount());
  });
});
