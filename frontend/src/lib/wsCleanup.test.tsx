import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, renderHook } from "@testing-library/react";
import React from "react";
import { getVaultWsUrl } from "./wsUrl";
import { useVaultPause } from "./useVaultPause";
import { DashboardGrid } from "@/components/dashboard/DashboardGrid";
import { SortableDashboardGrid } from "@/components/dashboard/SortableDashboardGrid";

describe("getVaultWsUrl", () => {
  const originalEnv = process.env.NEXT_PUBLIC_WS_URL;

  afterEach(() => {
    if (originalEnv === undefined) {
      delete process.env.NEXT_PUBLIC_WS_URL;
    } else {
      process.env.NEXT_PUBLIC_WS_URL = originalEnv;
    }
    vi.unstubAllGlobals();
  });

  it("selects wss:// when window.location.protocol is https:", () => {
    delete process.env.NEXT_PUBLIC_WS_URL;
    vi.stubGlobal("location", {
      protocol: "https:",
      host: "vault.example.com",
    });
    expect(getVaultWsUrl()).toBe("wss://vault.example.com/api/ws/vault");
  });

  it("selects ws:// when window.location.protocol is http:", () => {
    delete process.env.NEXT_PUBLIC_WS_URL;
    vi.stubGlobal("location", {
      protocol: "http:",
      host: "localhost:3000",
    });
    expect(getVaultWsUrl()).toBe("ws://localhost:3000/api/ws/vault");
  });

  it("returns NEXT_PUBLIC_WS_URL when configured", () => {
    process.env.NEXT_PUBLIC_WS_URL = "wss://custom.example.com/ws";
    expect(getVaultWsUrl()).toBe("wss://custom.example.com/ws");
  });
});

describe("WebSocket unmount cleanup", () => {
  let createdSockets: Array<{
    url: string;
    onclose: (() => void) | null;
    onmessage: ((evt: { data: string }) => void) | null;
    close: () => void;
  }>;

  beforeEach(() => {
    vi.useFakeTimers();
    createdSockets = [];

    const MockWebSocket = vi.fn().mockImplementation((url: string) => {
      const socket = {
        url,
        onclose: null as (() => void) | null,
        onmessage: null as ((evt: { data: string }) => void) | null,
        close: vi.fn(() => {
          // Simulate asynchronous close event firing after cleanup
          setTimeout(() => {
            socket.onclose?.();
          }, 10);
        }),
      };
      createdSockets.push(socket);
      return socket;
    });

    vi.stubGlobal("WebSocket", MockWebSocket);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ paused: false }),
      })
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("useVaultPause does not reconnect after unmount when close() fires asynchronously", () => {
    const { unmount } = renderHook(() => useVaultPause());
    expect(createdSockets).toHaveLength(1);

    unmount();
    vi.advanceTimersByTime(15_000);

    expect(createdSockets).toHaveLength(1);
  });

  it("DashboardGrid does not reconnect after unmount when close() fires asynchronously", () => {
    const { unmount } = render(<DashboardGrid />);
    expect(createdSockets).toHaveLength(1);

    unmount();
    vi.advanceTimersByTime(15_000);

    expect(createdSockets).toHaveLength(1);
  });

  it("SortableDashboardGrid does not reconnect after unmount when close() fires asynchronously", () => {
    const { unmount } = render(<SortableDashboardGrid />);
    expect(createdSockets).toHaveLength(1);

    unmount();
    vi.advanceTimersByTime(15_000);

    expect(createdSockets).toHaveLength(1);
  });
});
