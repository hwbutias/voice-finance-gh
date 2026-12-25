import { describe, expect, it } from "vitest";
import { networkFromSim, simCardsFrom, suggestedSim } from "./sim";

describe("the SIM's network", () => {
  it("from the code where every source agrees, AT only from the SIM's own name", () => {
    expect(networkFromSim({ mccmnc: "620-01" })).toBe("mtn");
    expect(networkFromSim({ mccmnc: "62002" })).toBe("telecel");
    expect(networkFromSim({ mccmnc: "62003", carrierName: "AT" })).toBe("at");
    expect(networkFromSim({ mccmnc: "62006", carrierName: "AirtelTigo" })).toBe("at");
    expect(networkFromSim({ mccmnc: "62003" })).toBeNull();
    expect(networkFromSim({ carrierName: "Vodafone GH" })).toBe("telecel");
    expect(networkFromSim({ carrierName: "Glo" })).toBeNull();
  });
  it("suggests the calling SIM on a two-SIM phone", () => {
    const sims = [{ slot: 0, mccmnc: "62002" }, { slot: 1, mccmnc: "62001", isDefaultVoice: true, number: "0244001250" }];
    expect(suggestedSim(sims)).toEqual({ network: "mtn", number: "0244001250" });
    expect(suggestedSim([{ carrierName: "Glo" }])).toBeNull();
    // The SIM with the person's own number wins over the default calling SIM.
    expect(suggestedSim(sims, "0201234567")).toMatchObject({ network: "mtn" });
    expect(suggestedSim([{ slot: 1, mccmnc: "62002", number: "+233201234567" }, { slot: 2, mccmnc: "62001", isDefaultVoice: true }], "020 123 4567")).toMatchObject({ network: "telecel" });
  });
  it("reads the phone's list safely", () => {
    expect(simCardsFrom({ simCards: () => JSON.stringify([{ mccmnc: "62001" }]) })).toEqual([{ mccmnc: "62001" }]);
    expect(simCardsFrom({ simCards: () => "not json" })).toEqual([]);
    expect(simCardsFrom(null)).toEqual([]);
  });
});
