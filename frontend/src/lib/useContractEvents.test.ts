import { renderHook, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { useContractEvents } from "./useContractEvents";

class MockEventSource {
  static instances: MockEventSource[] = [];

  url: string;
  onopen: ((ev: Event) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  close = vi.fn();
  private listeners = new Map<string, Set<(ev: MessageEvent) => void>>();

  constructor(url: string) {
    this.url = url;
    MockEventSource.instances.push(this);
  }

  addEventListener(type: string, cb: (ev: MessageEvent) => void) {
    if (!this.listeners.has(type)) {
      this.listeners.set(type, new Set());
    }
    this.listeners.get(type)!.add(cb);
  }

  emit(type: string, data = "{}") {
    const event = { data } as MessageEvent;
    this.listeners.get(type)?.forEach((cb) => cb(event));
  }
}

describe("useContractEvents", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    MockEventSource.instances = [];
    vi.stubGlobal("EventSource", MockEventSource);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          data: { totalAssets: "100", sharePrice: "1000000", userBalance: "50" },
        }),
      })
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("recovers from SSE error via backoff reconnect and stops polling on open", async () => {
    const { result } = renderHook(() =>
      useContractEvents({ apiBaseUrl: "http://localhost:3001", pollIntervalMs: 30_000 })
    );

    expect(MockEventSource.instances).toHaveLength(1);
    const firstStream = MockEventSource.instances[0];

    act(() => {
      firstStream.onerror?.(new Event("error"));
    });

    expect(firstStream.close).toHaveBeenCalledTimes(1);
    expect(result.current.connectionState).toBe("polling");
    expect(fetch).toHaveBeenCalledTimes(1);

    // Advance past initial 1s backoff
    await act(async () => {
      vi.advanceTimersByTime(1_000);
    });

    expect(MockEventSource.instances).toHaveLength(2);
    const secondStream = MockEventSource.instances[1];

    act(() => {
      secondStream.onopen?.(new Event("open"));
    });

    expect(result.current.connectionState).toBe("connected");

    // Polling should be stopped
    await act(async () => {
      vi.advanceTimersByTime(60_000);
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("cancels pending reconnects on unmount mid-backoff", async () => {
    const { unmount } = renderHook(() =>
      useContractEvents({ apiBaseUrl: "http://localhost:3001" })
    );

    const firstStream = MockEventSource.instances[0];
    act(() => {
      firstStream.onerror?.(new Event("error"));
    });

    unmount();

    await act(async () => {
      vi.advanceTimersByTime(5_000);
    });

    expect(MockEventSource.instances).toHaveLength(1);
  });

  it("cancels pending reconnects and closes stream when options change", async () => {
    const { rerender } = renderHook(
      ({ apiBaseUrl, walletAddress }) => useContractEvents({ apiBaseUrl, walletAddress }),
      { initialProps: { apiBaseUrl: "http://localhost:3001", walletAddress: "GABC" } }
    );

    const firstStream = MockEventSource.instances[0];
    act(() => {
      firstStream.onerror?.(new Event("error"));
    });

    rerender({ apiBaseUrl: "http://localhost:3002", walletAddress: "GXYZ" });

    expect(MockEventSource.instances).toHaveLength(2);
    expect(MockEventSource.instances[1].url).toBe("http://localhost:3002/api/v1/events/stream");

    await act(async () => {
      vi.advanceTimersByTime(5_000);
    });

    // No extra reconnect from the old stream
    expect(MockEventSource.instances).toHaveLength(2);
  });
});
