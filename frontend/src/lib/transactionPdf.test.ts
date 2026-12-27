import { describe, expect, it } from "vitest";
import { buildTransactionPdf, parseAmountToStroops, type PdfTransaction } from "./transactionPdf";

describe("parseAmountToStroops", () => {
  it("parses raw integer stroop strings", () => {
    expect(parseAmountToStroops("100000000")).toBe(100_000_000n);
  });

  it("parses decimal and unit-suffixed amount strings", () => {
    expect(parseAmountToStroops("2.5 USDC")).toBe(25_000_000n);
    expect(parseAmountToStroops("1,234.5678901 USDC")).toBe(12_345_678_901n);
  });

  it("preserves precision for values exceeding Number.MAX_SAFE_INTEGER", () => {
    expect(parseAmountToStroops("9007199254740993")).toBe(9_007_199_254_740_993n);
  });
});

describe("buildTransactionPdf", () => {
  it("computes exact BigInt summary totals for confirmed rows only while rendering all rows", () => {
    const transactions: PdfTransaction[] = [
      {
        hash: "hash-confirmed-deposit-stroops",
        date: "2026-01-01T00:00:00.000Z",
        type: "deposit",
        amount: "100000000",
        status: "confirmed",
      },
      {
        hash: "hash-confirmed-deposit-large",
        date: "2026-01-02T00:00:00.000Z",
        type: "deposit",
        amount: "9007199254740993",
        status: "confirmed",
      },
      {
        hash: "hash-pending-deposit",
        date: "2026-01-03T00:00:00.000Z",
        type: "deposit",
        amount: "50000000",
        status: "pending",
      },
      {
        hash: "hash-confirmed-withdraw",
        date: "2026-01-04T00:00:00.000Z",
        type: "withdraw",
        amount: "2.5 USDC",
        status: "confirmed",
      },
      {
        hash: "hash-failed-withdraw",
        date: "2026-01-05T00:00:00.000Z",
        type: "withdraw",
        amount: "99.0 USDC",
        status: "failed",
      },
      {
        hash: "hash-confirmed-harvest",
        date: "2026-01-06T00:00:00.000Z",
        type: "harvest",
        amount: "12345678",
        status: "confirmed",
      },
    ];

    const pdf = buildTransactionPdf({
      transactions,
      address: "GABC123",
      dateRange: "2026-01-01 to 2026-01-06",
      generatedAt: new Date("2026-01-07T00:00:00.000Z"),
    });

    // 100000000 + 9007199254740993 = 9007199354740993 stroops = 900719935.4740993
    expect(pdf).toContain(
      "Deposited: 900719935.4740993    Withdrawn: 2.5000000    Net yield: 1.2345678",
    );
    expect(pdf).toContain("pending");
    expect(pdf).toContain("failed");
    expect(pdf).toContain("confirmed");
  });
});
