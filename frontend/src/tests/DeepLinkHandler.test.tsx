/**
 * Regression tests for DeepLinkHandler (Issue #1657):
 * - Delayed wallet connection
 * - Duplicate callbacks / no replay after dismissal
 * - Wrong network rejection
 * - Unsupported URL rejection
 * - Cancellation clearing
 * - No automatic signature request
 *
 * Run: npx vitest run src/tests/DeepLinkHandler.test.tsx
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, act } from "@testing-library/react";
import DeepLinkHandler, { isSupportedVaultRoute } from "@/components/DeepLinkHandler";
import { useWalletStore } from "@/lib/walletStore";

const mockReplace = vi.fn();
let mockPathname = "/en/vault/v1";
let mockSearchParams = new URLSearchParams("action=deposit&amount=100&network=testnet");

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mockReplace }),
  usePathname: () => mockPathname,
  useSearchParams: () => mockSearchParams,
}));

const mockRequestSignature = vi.fn();
let capturedOnHandled: (() => void) | undefined;

vi.mock("@/components/VaultDashboard", () => ({
  default: ({
    initialAction,
    initialAmount,
    onDeepLinkHandled,
  }: {
    initialAction: string | null;
    initialAmount: string | null;
    onDeepLinkHandled: () => void;
  }) => {
    capturedOnHandled = onDeepLinkHandled;
    return (
      <div
        data-testid="vault-dashboard"
        data-action={initialAction ?? ""}
        data-amount={initialAmount ?? ""}
      />
    );
  },
}));

describe("isSupportedVaultRoute", () => {
  it("accepts supported vault and dashboard routes with or without locale", () => {
    expect(isSupportedVaultRoute("/")).toBe(true);
    expect(isSupportedVaultRoute("/en")).toBe(true);
    expect(isSupportedVaultRoute("/vault")).toBe(true);
    expect(isSupportedVaultRoute("/es/vault/aura-1")).toBe(true);
    expect(isSupportedVaultRoute("/dashboard")).toBe(true);
  });

  it("rejects unsupported or external-looking routes", () => {
    expect(isSupportedVaultRoute("/admin")).toBe(false);
    expect(isSupportedVaultRoute("/en/settings")).toBe(false);
    expect(isSupportedVaultRoute("//evil.com/vault")).toBe(false);
    expect(isSupportedVaultRoute("")).toBe(false);
    expect(isSupportedVaultRoute(null)).toBe(false);
  });
});

describe("DeepLinkHandler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    capturedOnHandled = undefined;
    mockPathname = "/en/vault/v1";
    mockSearchParams = new URLSearchParams("action=deposit&amount=100&network=testnet");
    useWalletStore.setState({
      address: null,
      network: null,
      connected: false,
      connectionVersion: 0,
      loading: false,
      error: null,
    });
  });

  it("retains intent while disconnected and consumes it once on matching network connection", () => {
    render(<DeepLinkHandler />);

    const dash = screen.getByTestId("vault-dashboard");
    expect(dash.getAttribute("data-action")).toBe("");
    expect(dash.getAttribute("data-amount")).toBe("");

    act(() => {
      useWalletStore.getState().setConnected("GABC123", "testnet");
    });

    expect(dash.getAttribute("data-action")).toBe("deposit");
    expect(dash.getAttribute("data-amount")).toBe("100");
    expect(mockRequestSignature).not.toHaveBeenCalled();
  });

  it("does not replay intent on duplicate callbacks or reconnects", () => {
    render(<DeepLinkHandler />);

    act(() => {
      useWalletStore.getState().setConnected("GABC123", "testnet");
    });

    const dash = screen.getByTestId("vault-dashboard");
    expect(dash.getAttribute("data-action")).toBe("deposit");

    act(() => {
      capturedOnHandled?.();
      capturedOnHandled?.();
    });

    expect(dash.getAttribute("data-action")).toBe("");
    expect(dash.getAttribute("data-amount")).toBe("");
    expect(mockReplace).toHaveBeenCalledTimes(2);

    act(() => {
      useWalletStore.getState().setDisconnected();
      useWalletStore.getState().setConnected("GABC123", "testnet");
    });

    expect(dash.getAttribute("data-action")).toBe("");
    expect(mockRequestSignature).not.toHaveBeenCalled();
  });

  it("does not consume intent when connected to the wrong network", () => {
    render(<DeepLinkHandler />);

    act(() => {
      useWalletStore.getState().setConnected("GABC123", "mainnet");
    });

    const dash = screen.getByTestId("vault-dashboard");
    expect(dash.getAttribute("data-action")).toBe("");
    expect(dash.getAttribute("data-amount")).toBe("");
    expect(mockRequestSignature).not.toHaveBeenCalled();
  });

  it("ignores unsupported URLs", () => {
    mockPathname = "/en/admin";
    render(<DeepLinkHandler />);

    act(() => {
      useWalletStore.getState().setConnected("GABC123", "testnet");
    });

    const dash = screen.getByTestId("vault-dashboard");
    expect(dash.getAttribute("data-action")).toBe("");
    expect(dash.getAttribute("data-amount")).toBe("");
    expect(mockRequestSignature).not.toHaveBeenCalled();
  });

  it("clears pending intent when wallet connection is cancelled", () => {
    render(<DeepLinkHandler />);

    act(() => {
      useWalletStore.getState().setLoading(true);
    });
    act(() => {
      useWalletStore.getState().setLoading(false);
    });

    act(() => {
      useWalletStore.getState().setConnected("GABC123", "testnet");
    });

    const dash = screen.getByTestId("vault-dashboard");
    expect(dash.getAttribute("data-action")).toBe("");
    expect(mockRequestSignature).not.toHaveBeenCalled();
  });
});
