import { describe, expect, it } from "vitest";
import { christmasSeason, openingDueToday } from "./christmas";

describe("Christmas", () => {
  it("is the season from 20 December to 6 January", () => {
    expect(christmasSeason(new Date(2026, 11, 19))).toBe(false);
    expect(christmasSeason(new Date(2026, 11, 20))).toBe(true);
    expect(christmasSeason(new Date(2026, 11, 25))).toBe(true);
    expect(christmasSeason(new Date(2027, 0, 6))).toBe(true);
    expect(christmasSeason(new Date(2027, 0, 7))).toBe(false);
    expect(christmasSeason(new Date(2026, 6, 25))).toBe(false);
  });

  it("plays the app's opening once a day, and only in the season", () => {
    const data = new Map<string, string>();
    const store = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
    expect(openingDueToday(new Date(2026, 11, 23, 9), store)).toBe(true);
    expect(openingDueToday(new Date(2026, 11, 23, 18), store)).toBe(false);
    expect(openingDueToday(new Date(2026, 11, 24, 8), store)).toBe(true);
    expect(openingDueToday(new Date(2026, 7, 1), store)).toBe(false);
  });
});
