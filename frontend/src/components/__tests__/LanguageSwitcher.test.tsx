import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { LanguageSwitcher } from "../LanguageSwitcher";

const mockPush = jest.fn();
let mockPathname = "/vaults/vault-123/transactions";
let mockLocale = "en";

jest.mock("next-intl", () => ({
  useLocale: () => mockLocale,
}));

jest.mock("@/i18n/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
    replace: jest.fn(),
  }),
  usePathname: () => mockPathname,
}));

describe("LanguageSwitcher", () => {
  beforeEach(() => {
    mockPush.mockClear();
    mockLocale = "en";
    mockPathname = "/vaults/vault-123/transactions";
    window.history.replaceState(
      {},
      "",
      "/en/vaults/vault-123/transactions?status=pending&page=2#recent"
    );
  });

  it("retains vault identifier, query parameters, and hash fragment when switching locales", () => {
    render(<LanguageSwitcher />);
    const select = screen.getByLabelText("Language");

    fireEvent.change(select, { target: { value: "es" } });

    expect(mockPush).toHaveBeenCalledWith(
      "/vaults/vault-123/transactions?status=pending&page=2#recent",
      { locale: "es" }
    );
  });

  it("avoids duplicate locale prefixes when pathname already includes a locale", () => {
    mockPathname = "/en/vaults/vault-123";
    window.history.replaceState({}, "", "/en/vaults/vault-123?tab=overview");

    render(<LanguageSwitcher />);
    const select = screen.getByLabelText("Language");

    fireEvent.change(select, { target: { value: "fr" } });

    expect(mockPush).toHaveBeenCalledWith("/vaults/vault-123?tab=overview", {
      locale: "fr",
    });
  });
});
