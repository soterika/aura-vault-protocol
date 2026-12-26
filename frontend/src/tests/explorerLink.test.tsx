import React from "react";
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { ExplorerLink } from "../components/ExplorerLink";
import { ExplorerMenu } from "../components/ExplorerMenu";

describe("ExplorerLink & ExplorerMenu network stability", () => {
  const originalEnv = process.env.NEXT_PUBLIC_STELLAR_NETWORK;

  afterEach(() => {
    cleanup();
    if (originalEnv === undefined) {
      delete process.env.NEXT_PUBLIC_STELLAR_NETWORK;
    } else {
      process.env.NEXT_PUBLIC_STELLAR_NETWORK = originalEnv;
    }
  });

  it("keeps historical testnet receipt URL stable when wallet/env network switches to mainnet", () => {
    process.env.NEXT_PUBLIC_STELLAR_NETWORK = "testnet";
    const { rerender } = render(
      <ExplorerLink type="tx" id="abc123def456" network="testnet" />
    );

    const linkBefore = screen.getByRole("link");
    expect(linkBefore.getAttribute("href")).toBe(
      "https://stellar.expert/explorer/testnet/tx/abc123def456"
    );

    // Simulate switching the wallet/env network to mainnet
    process.env.NEXT_PUBLIC_STELLAR_NETWORK = "mainnet";
    rerender(<ExplorerLink type="tx" id="abc123def456" network="testnet" />);

    const linkAfter = screen.getByRole("link");
    expect(linkAfter.getAttribute("href")).toBe(
      "https://stellar.expert/explorer/testnet/tx/abc123def456"
    );
  });

  it("renders a copyable identifier without a link for unknown networks", () => {
    render(<ExplorerLink type="tx" id="abc123def456" network="futurenet" />);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByRole("button", { name: /Copy tx abc123def456/i })).toBeTruthy();
  });

  it("keeps ExplorerMenu consistent for unknown networks (copyable identifier, no explorer links)", () => {
    render(<ExplorerMenu type="tx" value="abc123def456" network="futurenet" />);
    expect(screen.queryByRole("button", { name: /Open .* in block explorer/i })).toBeNull();
    expect(screen.getByRole("button", { name: /Copy tx abc123def456/i })).toBeTruthy();
  });

  it("falls back to NEXT_PUBLIC_STELLAR_NETWORK when network metadata is missing", () => {
    process.env.NEXT_PUBLIC_STELLAR_NETWORK = "mainnet";
    render(<ExplorerLink type="tx" id="abc123def456" />);
    expect(screen.getByRole("link").getAttribute("href")).toBe(
      "https://stellar.expert/explorer/mainnet/tx/abc123def456"
    );
  });
});
