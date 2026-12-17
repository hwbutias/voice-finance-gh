import { describe, expect, it } from "vitest";
import { STRINGS as strings } from "../i18n";
import { pickVoice } from "../voice/voice-out";
import { STEPS } from "./flow";
import { sayDigits, stepScript } from "./spoken";

describe("low-literacy onboarding: spoken steps (Phase 5)", () => {
  it("has a script for every step in both languages", () => {
    for (const lang of ["en", "tw"] as const) for (const step of STEPS) expect(stepScript(step, lang).length).toBeGreaterThan(20);
  });

  it("names the buttons exactly as the screen shows them", () => {
    for (const lang of ["en", "tw"] as const) {
      const o = strings[lang].onboarding;
      expect(stepScript("welcome", lang)).toContain(o.start);
      expect(stepScript("language", lang)).toContain(o.next);
      expect(stepScript("phone", lang)).toContain(o.sendCode);
      expect(stepScript("phone", lang, { typedPhone: "055 880 0487" })).toContain(o.sendCode);
      expect(stepScript("code", lang)).toContain(o.verify);
      for (const m of ["individual", "agent", "business"] as const) expect(stepScript("mode", lang)).toContain(o.modes[m][0]);
      expect(stepScript("mode", lang)).toContain(o.next);
      expect(stepScript("privacy", lang)).toContain(o.next);
      expect(stepScript("permissions", lang)).toContain(o.allow);
      expect(stepScript("permissions", lang)).toContain(o.notNow);
      expect(stepScript("permissions", lang)).toContain(o.finish);
      expect(stepScript("done", lang)).toContain(o.looks.simple[0]);
      expect(stepScript("done", lang)).toContain(o.looks.full[0]);
      expect(stepScript("done", lang)).toContain(o.open);
    }
  });

  it("reads a phone number back digit by digit, in groups", () => {
    expect(sayDigits("055 880 0487", "en")).toBe("zero, five, five. eight, eight, zero. zero, four, eight, seven");
    expect(sayDigits("024", "tw")).toBe("hwee, mmienu, ɛnan");
    expect(stepScript("phone", "en", { typedPhone: "055 880 0487" })).toContain("You typed: zero, five, five.");
  });

  it("never says a code or any six-digit number, only the number it was sent to", () => {
    const script = stepScript("code", "en", { sentTo: "024 412 3456" });
    expect(script).toContain("zero, two, four. four, one, two. three, four, five, six");
    expect(script).not.toMatch(/\d/);
    expect(script).toMatch(/Never tell this code/);
  });

  it("speaks Twi only with a Twi or Akan voice, never an English one", () => {
    const en = [{ lang: "en-US" }, { lang: "en-GB" }];
    expect(pickVoice(en, "tw")).toBeNull();
    expect(pickVoice([...en, { lang: "ak-GH" }], "tw")).toEqual({ lang: "ak-GH" });
    expect(pickVoice([{ lang: "tw" }], "tw")).toEqual({ lang: "tw" });
    expect(pickVoice([{ lang: "twq-NE" }], "tw")).toBeNull(); // Tasawaq is not Twi
    expect(pickVoice(en, "en")).toEqual({ lang: "en-GB" });
    expect(pickVoice([{ lang: "en_US" }, { lang: "en-GH" }], "en")).toEqual({ lang: "en-GH" });
    expect(pickVoice([{ lang: "fr-FR" }], "en")).toBeNull();
  });
});
