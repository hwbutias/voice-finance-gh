import { afterEach, describe, expect, it, vi } from "vitest";
import { simCards, useSim } from "./bridge";

afterEach(() => vi.unstubAllGlobals());

describe("SIM cards from the Android app", () => {
  it("reads each active SIM and skips malformed entries", () => {
    const used: number[] = [];
    vi.stubGlobal("window", {
      VFNative: {
        simCards: () =>
          JSON.stringify([
            { slot: 1, subscriptionId: 3, carrierName: "Telecel", mccmnc: "62002", number: "", isDefaultVoice: true },
            { slot: 2, subscriptionId: 4, carrierName: "MTN", mccmnc: "62001" },
            { slot: "x" },
          ]),
        useSim: (id: number) => (used.push(id), true),
      },
    });
    expect(simCards()).toEqual([
      { slot: 1, subscriptionId: 3, carrierName: "Telecel", mccmnc: "62002", number: "", isDefaultVoice: true },
      { slot: 2, subscriptionId: 4, carrierName: "MTN", mccmnc: "62001", number: "", isDefaultVoice: false },
    ]);
    expect(useSim(4)).toBe(true);
    expect(used).toEqual([4]);
  });

  it("is empty outside the app or on bad data", () => {
    vi.stubGlobal("window", {});
    expect(simCards()).toEqual([]);
    expect(useSim(1)).toBe(false);
    vi.stubGlobal("window", { VFNative: { simCards: () => "not json" } });
    expect(simCards()).toEqual([]);
  });
});
