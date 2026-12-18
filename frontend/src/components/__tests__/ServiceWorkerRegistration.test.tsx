import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ServiceWorkerRegistration } from "../ServiceWorkerRegistration";

describe("ServiceWorkerRegistration", () => {
  let reloadMock: ReturnType<typeof vi.fn>;
  let swListeners: Record<string, Set<EventListener>>;
  let regListeners: Record<string, Set<EventListener>>;
  let mockWaitingWorker: { postMessage: ReturnType<typeof vi.fn> };
  let mockRegistration: {
    scope: string;
    waiting: typeof mockWaitingWorker | null;
    installing: null;
    addEventListener: ReturnType<typeof vi.fn>;
    removeEventListener: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    swListeners = {};
    regListeners = {};
    reloadMock = vi.fn();

    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...window.location, reload: reloadMock },
    });

    mockWaitingWorker = { postMessage: vi.fn() };
    mockRegistration = {
      scope: "/",
      waiting: mockWaitingWorker,
      installing: null,
      addEventListener: vi.fn((type: string, cb: EventListener) => {
        (regListeners[type] ??= new Set()).add(cb);
      }),
      removeEventListener: vi.fn((type: string, cb: EventListener) => {
        regListeners[type]?.delete(cb);
      }),
    };

    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: {
        controller: {},
        register: vi.fn().mockResolvedValue(mockRegistration),
        addEventListener: vi.fn((type: string, cb: EventListener) => {
          (swListeners[type] ??= new Set()).add(cb);
        }),
        removeEventListener: vi.fn((type: string, cb: EventListener) => {
          swListeners[type]?.delete(cb);
        }),
      },
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("defers update prompt and reloads during signing, then reloads once after user accepts", async () => {
    const { rerender, unmount } = render(
      <ServiceWorkerRegistration isSigning={true} />
    );

    await waitFor(() => {
      expect(navigator.serviceWorker.register).toHaveBeenCalledTimes(1);
    });

    // Update prompt is hidden while signing
    expect(screen.queryByRole("button", { name: "Update" })).toBeNull();
    expect(mockWaitingWorker.postMessage).not.toHaveBeenCalled();
    expect(reloadMock).not.toHaveBeenCalled();

    // Even if controllerchange fires unexpectedly during signing, zero reloads occur
    swListeners["controllerchange"]?.forEach((cb) => cb(new Event("controllerchange")));
    expect(reloadMock).not.toHaveBeenCalled();

    // After settlement/cancellation, update action is offered
    rerender(<ServiceWorkerRegistration isSigning={false} />);
    const updateBtn = await screen.findByRole("button", { name: "Update" });
    expect(reloadMock).not.toHaveBeenCalled();

    // User accepts update -> SKIP_WAITING posted, then controllerchange triggers 1 reload
    fireEvent.click(updateBtn);
    expect(mockWaitingWorker.postMessage).toHaveBeenCalledWith({
      type: "SKIP_WAITING",
    });

    swListeners["controllerchange"]?.forEach((cb) => cb(new Event("controllerchange")));
    expect(reloadMock).toHaveBeenCalledTimes(1);

    // Unmount cleans up worker listeners
    unmount();
    expect(navigator.serviceWorker.removeEventListener).toHaveBeenCalledWith(
      "controllerchange",
      expect.any(Function)
    );
    expect(mockRegistration.removeEventListener).toHaveBeenCalledWith(
      "updatefound",
      expect.any(Function)
    );
  });
});
