import { describe, expect, it } from "vitest";
import { featureAreas, type Screen } from "./usage";

const base: Screen = { mode: "personal", tab: "home", voice: false, language: "en", bills: false, insights: false, cash: false, scan: false };

describe("featureAreas", () => {
  it("counts the tab on show", () => {
    expect(featureAreas(base)).toEqual(["home"]);
    expect(featureAreas({ ...base, tab: "activity" })).toEqual(["activity"]);
    expect(featureAreas({ ...base, tab: "automation" })).toEqual(["automation"]);
  });
  it("counts nothing for Profile", () => expect(featureAreas({ ...base, tab: "profile" })).toEqual([]));
  it("counts an open screen over the tab beneath it", () => {
    expect(featureAreas({ ...base, bills: true })).toEqual(["bills"]);
    expect(featureAreas({ ...base, insights: true })).toEqual(["insights"]);
  });
  it("counts the assistant, and Twi voice when the app is in Twi", () => {
    expect(featureAreas({ ...base, voice: true })).toEqual(["assistant"]);
    expect(featureAreas({ ...base, voice: true, language: "tw" })).toEqual(["assistant", "voice_twi"]);
  });
  it("counts agent and business modes", () => {
    expect(featureAreas({ ...base, mode: "agent" })).toEqual(["agent"]);
    expect(featureAreas({ ...base, mode: "business", tab: "activity" })).toEqual(["business"]);
  });
});
