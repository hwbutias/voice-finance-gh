import { describe, expect, it } from "vitest";
import { add, cedis, formatCedis, parseCedis, pesewas, subtract, ZERO } from "../src/money.js";

describe("pesewas()", () => {
  it("accepts whole numbers", () => {
    expect(pesewas(150)).toBe(150);
    expect(pesewas(-500)).toBe(-500);
  });

  it("rejects fractions, NaN and unsafe numbers", () => {
    expect(() => pesewas(1.5)).toThrow(RangeError);
    expect(() => pesewas(Number.NaN)).toThrow(RangeError);
    expect(() => pesewas(Number.MAX_SAFE_INTEGER + 1)).toThrow(RangeError);
  });
});

describe("cedis()", () => {
  it("converts whole cedis to pesewas", () => {
    expect(cedis(100)).toBe(10_000);
    expect(cedis(0)).toBe(ZERO);
  });

  it("refuses fractional cedis, so floats never sneak in", () => {
    expect(() => cedis(0.1)).toThrow(RangeError);
  });
});

describe("add / subtract", () => {
  it("is exact where floating point is not", () => {
    // 0.10 + 0.20 in floats is 0.30000000000000004
    expect(add(pesewas(10), pesewas(20))).toBe(30);
  });

  it("can produce a negative difference (e.g. shortfall)", () => {
    expect(subtract(cedis(200), cedis(300))).toBe(-10_000);
  });
});

describe("parseCedis()", () => {
  it.each([
    ["100", 10_000],
    ["100.5", 10_050],
    ["100.50", 10_050],
    ["0.01", 1],
    ["1,000", 100_000],
    ["1,000.50", 100_050],
    ["1,234,567.89", 123_456_789],
    ["GH₵1,000", 100_000],
    ["gh¢ 50", 5_000],
    ["GHS 250", 25_000],
    ["GHC250", 25_000],
    ["₵50", 5_000],
    ["100 cedis", 10_000],
    ["1 cedi", 100],
    ["  4000  ", 400_000],
    ["0", 0],
  ])("parses %j as %i pesewas", (input, expected) => {
    expect(parseCedis(input)).toEqual({ ok: true, pesewas: expected });
  });

  it.each([
    ["", "empty"],
    ["   ", "empty"],
    ["cedis", "empty"],
    ["-5", "negative"],
    ["GH₵-5", "negative"],
    ["10.555", "too_many_decimals"],
    ["1,00", "invalid_format"],
    ["10,0000", "invalid_format"],
    [".50", "invalid_format"],
    ["1.2.3", "invalid_format"],
    ["abc", "invalid_format"],
    ["one hundred", "invalid_format"],
    ["100 dollars", "invalid_format"],
    ["999999999999999999", "too_large"],
  ])("rejects %j with %s", (input, error) => {
    expect(parseCedis(input)).toEqual({ ok: false, error });
  });
});

describe("formatCedis()", () => {
  it.each([
    [0, "GH₵0.00"],
    [1, "GH₵0.01"],
    [10_000, "GH₵100.00"],
    [100_050, "GH₵1,000.50"],
    [123_456_789, "GH₵1,234,567.89"],
    [-500, "-GH₵5.00"],
  ])("formats %i as %s", (amount, expected) => {
    expect(formatCedis(pesewas(amount))).toBe(expected);
  });

  it("round-trips with parseCedis", () => {
    const parsed = parseCedis("GH₵1,234.05");
    expect(parsed.ok && formatCedis(parsed.pesewas)).toBe("GH₵1,234.05");
  });
});
