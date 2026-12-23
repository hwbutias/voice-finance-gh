import { describe, expect, it } from "vitest";
import { suggestOwnNetwork } from "./own-network";

describe("suggesting the person's own network from their sign-in number", () => {
  it("suggests by prefix, to be confirmed", () => {
    expect(suggestOwnNetwork("0244001260")).toBe("mtn");
    expect(suggestOwnNetwork("0551234567")).toBe("mtn");
    expect(suggestOwnNetwork("0201234567")).toBe("telecel");
    expect(suggestOwnNetwork("0571234567")).toBe("at");
  });
  it("suggests nothing for an unknown prefix or a bad number", () => {
    expect(suggestOwnNetwork("0301234567")).toBeNull();
    expect(suggestOwnNetwork("024123")).toBeNull();
    expect(suggestOwnNetwork(null)).toBeNull();
  });
});
