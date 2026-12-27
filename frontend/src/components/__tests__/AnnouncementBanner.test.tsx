import { render, screen, waitFor, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import AnnouncementBanner from "../AnnouncementBanner";

function setVisibilityState(state: DocumentVisibilityState) {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => state,
  });
  document.dispatchEvent(new Event("visibilitychange"));
}

describe("AnnouncementBanner", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("refreshes on visibility regain, coalesces overlapping requests, preserves stale notices on failure, and clears on empty success", async () => {
    const initialNotices = [
      {
        id: "maint-1",
        type: "warning",
        title: "Scheduled Maintenance",
        message: "Vault deposits paused for 15 minutes.",
      },
    ];

    let resolveCoalesced: ((value: Response) => void) | undefined;
    const fetchMock = vi
      .fn()
      // 1. Initial mount fetch
      .mockResolvedValueOnce(
        new Response(JSON.stringify(initialNotices), { status: 200 })
      )
      // 2. Coalesced visibility-regain fetch (slow, resolves with updated notice)
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            resolveCoalesced = resolve;
          })
      )
      // 3. Failed refresh
      .mockRejectedValueOnce(new Error("Network error"))
      // 4. Successful empty response
      .mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }));

    vi.stubGlobal("fetch", fetchMock);

    render(<AnnouncementBanner />);

    // Initial notice is rendered
    expect(await screen.findByText("Scheduled Maintenance")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Simulate rapid tab switching while the second request is in flight
    await act(async () => {
      setVisibilityState("hidden");
      setVisibilityState("visible");
      setVisibilityState("hidden");
      setVisibilityState("visible");
    });

    // Overlapping visibility-regain triggers should coalesce into a single fetch
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const updatedNotices = [
      {
        id: "maint-2",
        type: "critical",
        title: "Extended Maintenance",
        message: "Please wait before withdrawing.",
      },
    ];

    await act(async () => {
      resolveCoalesced?.(
        new Response(JSON.stringify(updatedNotices), { status: 200 })
      );
    });

    expect(await screen.findByText("Extended Maintenance")).toBeInTheDocument();
    expect(screen.queryByTestId("stale-indicator")).not.toBeInTheDocument();

    // Simulate failed refresh on visibility regain
    await act(async () => {
      setVisibilityState("visible");
    });

    await waitFor(() => {
      expect(screen.getByTestId("stale-indicator")).toBeInTheDocument();
    });
    // Last successful notice is preserved
    expect(screen.getByText("Extended Maintenance")).toBeInTheDocument();

    // Simulate successful empty response on visibility regain
    await act(async () => {
      setVisibilityState("visible");
    });

    await waitFor(() => {
      expect(screen.queryByText("Extended Maintenance")).not.toBeInTheDocument();
    });
    expect(screen.queryByTestId("stale-indicator")).not.toBeInTheDocument();
  });
});
