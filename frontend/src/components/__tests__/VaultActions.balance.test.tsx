// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OnboardingProvider } from "../OnboardingChecklist";
import VaultActions from "../VaultActions";
import { useWalletStore } from "@/lib/walletStore";

vi.mock("@/lib/useVaultPause", () => ({ useVaultPause: () => ({ isPaused: false }) }));
vi.mock("../TransactionModal", () => ({
  default: ({ type, balance }: { type: string; balance: string }) => (
    <div data-testid="transaction-modal">{type}:{balance}</div>
  ),
}));

function renderActions() {
  return render(<OnboardingProvider><VaultActions /></OnboardingProvider>);
}

describe("VaultActions wallet balance", () => {
  beforeEach(() => {
    useWalletStore.setState({ address: null, connected: false, network: null });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it("requests the connected address and passes its balance to TransactionModal", async () => {
    const address = "GABCDEF0123456789";
    useWalletStore.setState({ address, connected: true, network: "TESTNET" });
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ balance: "237.45", share_price: "1.25" }),
    });
    vi.stubGlobal("fetch", fetchMock);
    renderActions();

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(fetchMock.mock.calls[0][0]).toBe(`/api/vault/balance_of?address=${encodeURIComponent(address)}`);
    await waitFor(() => expect(screen.getByText("237.45")).toBeTruthy());
    fireEvent.click(screen.getByRole("tab", { name: /withdraw/i }));
    fireEvent.click(screen.getByRole("button", { name: "Withdraw" }));
    expect(screen.getByTestId("transaction-modal").textContent).toBe("withdraw:237.45");
  });

  it("keeps actions disabled while the connected wallet balance is loading", () => {
    useWalletStore.setState({ address: "GCONNECTED", connected: true, network: "TESTNET" });
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => undefined)));
    renderActions();
    expect(screen.getByRole("button", { name: "Loading balance…" }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("tab", { name: /withdraw/i }));
    expect(screen.getByRole("button", { name: "Withdraw" }).hasAttribute("disabled")).toBe(true);
    expect(screen.queryByTestId("transaction-modal")).toBeNull();
  });

  it("keeps actions disabled when the balance request fails and offers retry", async () => {
    useWalletStore.setState({ address: "GFAILED", connected: true, network: "TESTNET" });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false }));
    renderActions();
    await waitFor(() => expect(screen.getByRole("button", { name: "Balance unavailable" })).toBeTruthy());
    expect(screen.getByRole("button", { name: "Balance unavailable" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Retry balance" })).toBeTruthy();
  });

  it("does not request a balance or allow transactions when disconnected", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    renderActions();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByText("Connect wallet")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Connect Wallet" }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("tab", { name: /withdraw/i }));
    expect(screen.getByRole("button", { name: "Withdraw" }).hasAttribute("disabled")).toBe(true);
  });
});
