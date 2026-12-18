import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useVaultEvents } from "@/lib/useVaultEvents";

class MockEventSource {
  static instances: MockEventSource[] = [];
  url: string;
  onopen: (() => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  listeners: Record<string, Array<() => void>> = {};
  closed = false;

  constructor(url: string) {
    this.url = url;
    MockEventSource.instances.push(this);
  }

  addEventListener(type: string, cb: () => void) {
    this.listeners[type] = this.listeners[type] ?? [];
    this.listeners[type].push(cb);
  }

  emitOpen() {
    this.onopen?.();
  }

  emitEvent(type: string) {
    for (const cb of this.listeners[type] ?? []) {
      cb();
    }
  }

  emitError() {
    this.onerror?.(new Event("error"));
  }

  close() {
    this.closed = true;
  }
}

describe("useVaultEvents", () => {
  const originalEventSource = globalThis.EventSource;

  beforeEach(() => {
    MockEventSource.instances = [];
    vi.useFakeTimers();
    (globalThis as unknown as { EventSource: typeof MockEventSource }).EventSource =
      MockEventSource;
  });

  afterEach(() => {
    vi.useRealTimers();
    globalThis.EventSource = originalEventSource;
  });

  it("opens an SSE connection to GET /api/v1/vault/events and marks live on open", () => {
    const onEvent = vi.fn();
    const { result } = renderHook(() =>
      useVaultEvents({ apiBaseUrl: "http://localhost:3001", onEvent }),
    );

    expect(MockEventSource.instances).toHaveLength(1);
    expect(MockEventSource.instances[0].url).toBe(
      "http://localhost:3001/api/v1/vault/events",
    );
    expect(result.current.isLive).toBe(false);

    act(() => {
      MockEventSource.instances[0].emitOpen();
    });

    expect(result.current.isLive).toBe(true);
  });

  it("invokes onEvent when vault_update, deposit, withdraw, or harvest events arrive", () => {
    const onEvent = vi.fn();
    renderHook(() =>
      useVaultEvents({ apiBaseUrl: "http://localhost:3001", onEvent }),
    );

    const es = MockEventSource.instances[0];
    act(() => {
      es.emitOpen();
      es.emitEvent("vault_update");
      es.emitEvent("deposit");
      es.emitEvent("withdraw");
      es.emitEvent("harvest");
    });

    expect(onEvent).toHaveBeenCalledTimes(4);
  });

  it("falls back to 30-s polling when EventSource is unavailable", () => {
    delete (globalThis as unknown as { EventSource?: unknown }).EventSource;
    const onEvent = vi.fn();

    const { result } = renderHook(() =>
      useVaultEvents({ apiBaseUrl: "http://localhost:3001", onEvent }),
    );

    expect(result.current.isLive).toBe(false);
    expect(onEvent).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(30_000);
    });

    expect(onEvent).toHaveBeenCalledTimes(1);
  });

  it("falls back to polling on SSE error and reconnects after delay", () => {
    const onEvent = vi.fn();
    const { result } = renderHook(() =>
      useVaultEvents({
        apiBaseUrl: "http://localhost:3001",
        onEvent,
        fallbackPollMs: 30_000,
        reconnectDelayMs: 5_000,
      }),
    );

    const firstEs = MockEventSource.instances[0];
    act(() => {
      firstEs.emitOpen();
    });
    expect(result.current.isLive).toBe(true);

    act(() => {
      firstEs.emitError();
    });
    expect(result.current.isLive).toBe(false);
    expect(firstEs.closed).toBe(true);

    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    expect(MockEventSource.instances).toHaveLength(2);
  });
});
