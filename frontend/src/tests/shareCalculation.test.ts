import { describe, it, expect } from "vitest";
import {
  calculateDepositShares,
  calculateWithdrawAssets,
  calculateMaxBalance,
} from "../utils/shareCalculation";

describe("calculateDepositShares", () => {
  it("calculates floor(amount * totalShares / totalAssets)", () => {
    expect(calculateDepositShares(100, 200, 400)).toBe(50);
    expect(calculateDepositShares(3, 10, 4)).toBe(7); // floor(7.5) = 7
  });

  it("handles dust amounts that round to zero", () => {
    expect(calculateDepositShares(1, 10, 1000)).toBe(0);
  });

  it("handles initial deposit when totalAssets is 0", () => {
    expect(calculateDepositShares(100, 0, 0)).toBe(100);
  });

  it("returns 0 for zero, negative, or non-finite inputs", () => {
    expect(calculateDepositShares(0, 100, 100)).toBe(0);
    expect(calculateDepositShares(-50, 100, 100)).toBe(0);
    expect(calculateDepositShares(NaN, 100, 100)).toBe(0);
    expect(calculateDepositShares(Infinity, 100, 100)).toBe(0);
    expect(calculateDepositShares(100, 0, 100)).toBe(0);
  });
});

describe("calculateWithdrawAssets", () => {
  it("calculates floor(shares * totalAssets / totalShares)", () => {
    expect(calculateWithdrawAssets(50, 200, 400)).toBe(100);
    expect(calculateWithdrawAssets(3, 4, 10)).toBe(7); // floor(7.5) = 7
  });

  it("handles dust shares that round to zero assets", () => {
    expect(calculateWithdrawAssets(1, 1000, 10)).toBe(0);
  });

  it("returns 0 for zero, negative, or non-finite inputs", () => {
    expect(calculateWithdrawAssets(0, 100, 100)).toBe(0);
    expect(calculateWithdrawAssets(-10, 100, 100)).toBe(0);
    expect(calculateWithdrawAssets(10, 0, 100)).toBe(0);
    expect(calculateWithdrawAssets(10, 100, 0)).toBe(0);
    expect(calculateWithdrawAssets(NaN, 100, 100)).toBe(0);
  });
});

describe("calculateMaxBalance", () => {
  it("subtracts gas reserve from balance", () => {
    expect(calculateMaxBalance(100, 0.01)).toBeCloseTo(99.99);
  });

  it("clamps to 0 when balance is less than gas reserve", () => {
    expect(calculateMaxBalance(0.005, 0.01)).toBe(0);
  });

  it("returns 0 for non-positive or non-finite balance", () => {
    expect(calculateMaxBalance(0, 0.01)).toBe(0);
    expect(calculateMaxBalance(-5, 0.01)).toBe(0);
    expect(calculateMaxBalance(NaN, 0.01)).toBe(0);
  });
});
