// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import TransactionModal from "../TransactionModal";

vi.mock("../toast", () => ({
  useToast: () => ({ info: vi.fn(), txSuccess: vi.fn(), error: vi.fn() }),
}));
vi.mock("@/lib/referral", () => ({ getStoredReferralCode: vi.fn(), clearReferralCode: vi.fn() }));
vi.mock("@/lib/explorerLinks", () => ({ resolveNetwork: vi.fn(), stellarExpertTxUrl: vi.fn(() => "https://example.test/tx") }));
vi.mock("@/lib/errorMessages", () => ({ getHumanReadableError: (message: string) => message }));

function Harness({ onClose }: { onClose: () => void }) {
  const [open, setOpen] = useState(false);
  return <><button data-testid="opener" onClick={() => setOpen(true)}>Open transaction</button>{open && <TransactionModal type="deposit" balance="100" onClose={() => { onClose(); setOpen(false); }} />}</>;
}

function dispatchTouch(target: Element, type: string, y: number) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, type === "touchend" ? "changedTouches" : "touches", { value: [{ clientY: y }] });
  target.dispatchEvent(event);
}

describe("TransactionModal dismissal behavior", () => {
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = "";
  });

  it("dismisses after a downward swipe reaches the threshold", () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    act(() => root.render(<Harness onClose={onClose} />));
    const opener = host.querySelector<HTMLButtonElement>("[data-testid=opener]")!;
    act(() => { opener.focus(); opener.click(); });
    const dialog = host.querySelector<HTMLElement>("[role=dialog]")!;

    act(() => {
      dispatchTouch(dialog, "touchstart", 20);
      dispatchTouch(dialog, "touchmove", 110);
      dispatchTouch(dialog, "touchend", 110);
    });
    expect(dialog.style.transform).toBe("");
    expect(onClose).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(320));
    expect(onClose).toHaveBeenCalledTimes(1);
    act(() => root.unmount());
  });

  it("returns focus to the invoking control after the exit animation", () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    act(() => root.render(<Harness onClose={onClose} />));
    const opener = host.querySelector<HTMLButtonElement>("[data-testid=opener]")!;
    act(() => { opener.focus(); opener.click(); });
    const closeButton = host.querySelector<HTMLButtonElement>("[data-cy=modal-close]")!;

    act(() => closeButton.click());
    act(() => vi.advanceTimersByTime(320));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(opener);
    act(() => root.unmount());
  });
});
