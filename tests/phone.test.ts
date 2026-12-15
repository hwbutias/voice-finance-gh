import { describe, expect, it } from "vitest";
import { formatPhone, maskPhone, normalizeGhanaPhone } from "../src/phone.js";

const AMA = { e164: "+233558800487", national: "0558800487" };

describe("normalizeGhanaPhone()", () => {
  it.each([
    "0558800487",
    "055 880 0487",
    "055-880-0487",
    "(055) 880.0487",
    "+233558800487",
    "+233 55 880 0487",
    "+233 055 880 0487",
    "233558800487",
    "00233558800487",
    "558800487",
    "  055 880 0487  ",
  ])("normalises %j", (input) => {
    expect(normalizeGhanaPhone(input)).toEqual({ ok: true, phone: AMA });
  });

  it("accepts numbers starting with 2 (e.g. 024)", () => {
    expect(normalizeGhanaPhone("024 123 4567")).toEqual({
      ok: true,
      phone: { e164: "+233241234567", national: "0241234567" },
    });
  });

  it.each([
    ["", "empty"],
    ["   ", "empty"],
    ["055 880 04a7", "invalid_characters"],
    ["055#8800487", "invalid_characters"],
    ["055 880", "too_short"],
    ["+233 55 880", "too_short"],
    ["05588004871", "too_long"],
    ["030 123 4567", "not_ghana_mobile"],
    ["+44 20 7946 0958", "not_ghana_mobile"],
  ])("rejects %j with %s", (input, error) => {
    expect(normalizeGhanaPhone(input)).toEqual({ ok: false, error });
  });

  it("does not report a network: that needs a live provider lookup", () => {
    const result = normalizeGhanaPhone("0558800487");
    expect(result.ok && Object.keys(result.phone).sort()).toEqual(["e164", "national"]);
  });
});

describe("formatPhone() / maskPhone()", () => {
  it("formats for reading back", () => {
    expect(formatPhone(AMA)).toBe("055 880 0487");
  });

  it("masks for confirmation screens", () => {
    expect(maskPhone(AMA)).toBe("055 ••• 0487");
  });
});
