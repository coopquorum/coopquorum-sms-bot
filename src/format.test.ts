import { describe, expect, it } from "vitest";
import { formatAmount } from "./format.js";

describe("formatAmount", () => {
  it.each([
    [34_500_000_000n, 7, "3,450"],
    [12_405_000_000n, 7, "1,240.5"],
    [1n, 7, "0.0000001"],
    [0n, 7, "0"],
    [12_345_678_901_234_567n, 7, "1,234,567,890.1234567"],
    [-15_000_000n, 7, "-1.5"],
    [1234n, 0, "1,234"],
  ])("formats %s with %i decimals as %s", (units, decimals, text) => {
    expect(formatAmount(units, decimals)).toBe(text);
  });
});
