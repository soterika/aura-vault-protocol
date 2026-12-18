import React from "react";
import { render, screen, act, waitFor } from "@testing-library/react";
import SharePriceAlertPanel, { SharePriceAlert } from "../SharePriceAlertPanel";
import { useWalletStore } from "@/lib/walletStore";

function makeAlert(id: string, threshold: number): SharePriceAlert {
  return {
    id,
    threshold,
    direction: "either",
    channels: ["toast"],
    active: true,
    createdAt: "2026-01-01T00:00:00.000Z",
  };
}

describe("SharePriceAlertPanel context isolation", () => {
  beforeEach(() => {
    localStorage.clear();
    useWalletStore.setState({
      address: "GACCOUNT_ONE",
      network: "TESTNET",
      connected: true,
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("clears thresholds on context switch, ignores late responses, and isolates by account/network/vault", async () => {
    let resolveFirstFetch!: (value: Response) => void;
    let resolveSecondFetch!: (value: Response) => void;

    const fetchMock = jest
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            resolveFirstFetch = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            resolveSecondFetch = resolve;
          }),
      );

    global.fetch = fetchMock as unknown as typeof fetch;

    render(<SharePriceAlertPanel vaultId="vault-a" />);

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/users/preferences?account=GACCOUNT_ONE&network=TESTNET&vault=vault-a",
      expect.any(Object),
    );

    // Switch to a second wallet & network before the first fetch resolves
    act(() => {
      useWalletStore.setState({
        address: "GACCOUNT_TWO",
        network: "PUBLIC",
        connected: true,
      });
    });

    // Empty state is shown immediately for the new context
    expect(screen.getByTestId("share-price-alerts-empty")).toHaveTextContent(
      /GACCOUNT_TWO.*PUBLIC/,
    );

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/users/preferences?account=GACCOUNT_TWO&network=PUBLIC&vault=vault-a",
      expect.any(Object),
    );

    // Late response for GACCOUNT_ONE arrives after switching to GACCOUNT_TWO
    await act(async () => {
      resolveFirstFetch({
        ok: true,
        json: async () => ({
          priceAlerts: [makeAlert("alert-1", 10)],
        }),
      } as unknown as Response);
    });

    // Late response must be ignored; GACCOUNT_TWO still shows empty state
    expect(screen.queryByText(/10% movement/)).not.toBeInTheDocument();
    expect(screen.getByTestId("share-price-alerts-empty")).toBeInTheDocument();

    // Now resolve GACCOUNT_TWO's own response
    await act(async () => {
      resolveSecondFetch({
        ok: true,
        json: async () => ({
          priceAlerts: [makeAlert("alert-2", 25)],
        }),
      } as unknown as Response);
    });

    await waitFor(() => {
      expect(screen.getByText(/25% movement/)).toBeInTheDocument();
    });
    expect(screen.queryByText(/10% movement/)).not.toBeInTheDocument();
  });
});
