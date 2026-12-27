import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { PortfolioExportButton } from "../PortfolioExportButton";
import * as portfolioExport from "@/lib/portfolioExport";

const basePosition: portfolioExport.PortfolioPosition = {
  shares: "100.00",
  underlyingBalance: "105.00",
  pricePerShare: "1.05",
  apy: "5.2%",
  yieldEarned: "5.00",
};

const baseTransactions: portfolioExport.ExportTransaction[] = [
  {
    date: "2026-01-01T00:00:00Z",
    type: "deposit",
    amount: "100.00",
    shares: "100.00",
    txHash: "tx1",
    priceAtTime: "1.00",
  },
];

describe("PortfolioExportButton", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("snapshots account, network, filters, valuationTime, and rows when export starts", async () => {
    let resolveExport!: () => void;
    const exportSpy = vi
      .spyOn(portfolioExport, "exportPortfolio")
      .mockImplementation(
        () =>
          new Promise<void>((resolve) => {
            resolveExport = resolve;
          })
      );

    const { rerender } = render(
      <PortfolioExportButton
        walletAddress="GACCOUNT_1"
        network="mainnet"
        filters={{ type: "deposit", range: "30d" }}
        valuationTime="2026-01-01T12:00:00Z"
        position={basePosition}
        transactions={baseTransactions}
      />
    );

    const button = screen.getByRole("button", { name: /download csv/i });
    fireEvent.click(button);

    // Rapid duplicate click while exporting should be ignored
    fireEvent.click(button);
    expect(exportSpy).toHaveBeenCalledTimes(1);

    // Mutate filters and transactions while export is in flight
    rerender(
      <PortfolioExportButton
        walletAddress="GACCOUNT_1"
        network="testnet"
        filters={{ type: "withdraw", range: "7d" }}
        valuationTime="2026-01-02T12:00:00Z"
        position={{ ...basePosition, underlyingBalance: "200.00" }}
        transactions={[]}
      />
    );

    expect(exportSpy).toHaveBeenCalledWith("csv", {
      walletAddress: "GACCOUNT_1",
      network: "mainnet",
      filters: { type: "deposit", range: "30d" },
      valuationTime: "2026-01-01T12:00:00Z",
      position: basePosition,
      transactions: baseTransactions,
    });

    resolveExport();
    await waitFor(() => {
      expect(screen.getByRole("button")).toHaveTextContent("✓ Downloaded");
    });
  });

  it("discards pending output after an account switch", async () => {
    let resolveExport!: () => void;
    vi.spyOn(portfolioExport, "exportPortfolio").mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveExport = resolve;
        })
    );

    const { rerender } = render(
      <PortfolioExportButton
        walletAddress="GACCOUNT_1"
        network="mainnet"
        position={basePosition}
        transactions={baseTransactions}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /download csv/i }));

    // Switch wallet while export is pending
    rerender(
      <PortfolioExportButton
        walletAddress="GACCOUNT_2"
        network="mainnet"
        position={basePosition}
        transactions={baseTransactions}
      />
    );

    resolveExport();
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /download csv/i })).toBeEnabled();
    });
    expect(screen.getByRole("button")).not.toHaveTextContent("✓ Downloaded");
  });
});
