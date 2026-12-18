import { describe, expect, it } from "vitest";
import { pickVoice } from "./voice-out";

describe("the English voice", () => {
  it("prefers a natural-sounding voice over the first English one in the list", () => {
    const voices = [
      { lang: "en-IN", name: "Rishi" },
      { lang: "en-GB", name: "Microsoft George" },
      { lang: "en-US", name: "Microsoft Aria Online (Natural)" },
    ];
    expect(pickVoice(voices, "en")?.name).toBe("Microsoft Aria Online (Natural)");
  });
  it("prefers Google's UK voice in Chrome, and never a novelty voice", () => {
    expect(pickVoice([{ lang: "en-US", name: "Zarvox" }, { lang: "en-GB", name: "Google UK English Female" }], "en")?.name).toBe("Google UK English Female");
    expect(pickVoice([{ lang: "en-US", name: "Bubbles" }], "en")).toBeNull();
  });
  it("never reads Twi with an English voice", () => {
    expect(pickVoice([{ lang: "en-GB", name: "Google UK English Female" }], "tw")).toBeNull();
  });
});
