import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  QUOTE_FRESHNESS_THRESHOLD_MS,
  QUOTE_REFRESH_INTERVAL_MS,
  UsdAmountConverter,
} from "../UsdAmountConverter";

describe("UsdAmountConverter", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: true,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("marks expired estimates as stale during an outage, preserves token amount, and restores on fresh quote", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          success: true,
          data: { priceUSD: 2, fetchedAt: new Date(Date.now()).toISOString() },
        }),
      })
      .mockRejectedValueOnce(new Error("Outage"))
      .mockRejectedValueOnce(new Error("Outage"))
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          success: true,
          data: {
            priceUSD: 3,
            fetchedAt: new Date(
              Date.now() + QUOTE_REFRESH_INTERVAL_MS * 3,
            ).toISOString(),
          },
        }),
      });
    vi.stubGlobal("fetch", fetchMock);

    render(<UsdAmountConverter tokenAmount="10" shareAmount="10" tokenSymbol="USDC" />);

    await act(async () => {
      await Promise.resolve();
    });

    expect(screen.getByText("≈ $20.00 USD")).toBeInTheDocument();
    expect(screen.getByText(/10 USDC/)).toBeInTheDocument();
    expect(screen.queryByText(/stale/i)).not.toBeInTheDocument();

    // Advance past freshness threshold while fetch fails (outage)
    const steps = Math.ceil(QUOTE_FRESHNESS_THRESHOLD_MS / QUOTE_REFRESH_INTERVAL_MS) + 1;
    for (let i = 0; i < steps; i++) {
      await act(async () => {
        vi.advanceTimersByTime(QUOTE_REFRESH_INTERVAL_MS);
        await Promise.resolve();
      });
    }

    expect(screen.getByText("≈ $20.00 USD (stale)")).toBeInTheDocument();
    expect(screen.getByText(/Price as of .* \(stale\)/)).toBeInTheDocument();
    expect(screen.getByText(/10 USDC/)).toBeInTheDocument();

    // Next refresh succeeds with a fresh quote
    await act(async () => {
      vi.advanceTimersByTime(QUOTE_REFRESH_INTERVAL_MS);
      await Promise.resolve();
    });

    expect(screen.getByText("≈ $30.00 USD")).toBeInTheDocument();
    expect(screen.queryByText(/stale/i)).not.toBeInTheDocument();
  });

  it("distinguishes missing prices from zero", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          success: true,
          data: { fetchedAt: new Date(Date.now()).toISOString() },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          success: true,
          data: { priceUSD: 0, fetchedAt: new Date(Date.now()).toISOString() },
        }),
      });
    vi.stubGlobal("fetch", fetchMock);

    render(<UsdAmountConverter tokenAmount="10" shareAmount="10" tokenSymbol="USDC" />);

    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByText("USD quote unavailable")).toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(QUOTE_REFRESH_INTERVAL_MS);
      await Promise.resolve();
    });
    expect(screen.getByText("≈ $0.00 USD")).toBeInTheDocument();
  });
});
