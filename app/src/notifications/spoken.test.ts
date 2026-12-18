import { describe, expect, it } from "vitest";
import type { Language } from "../i18n";
import { spokenAlerter, spokenText } from "./spoken";
import type { Notice } from "./store";
import { noticeText } from "./text";

const notice = (id: string, over: Partial<Notice> = {}): Notice => ({
  id,
  kind: "money_received",
  data: { amount_minor: 5000, account_name: "MTN MoMo" },
  createdAt: "2026-12-18T10:00:00Z",
  read: false,
  ...over,
});

function setup(hasVoice = true) {
  const said: Array<{ text: string; language: Language }> = [];
  const alert = spokenAlerter((text, language) => (hasVoice ? (said.push({ text, language }), true) : false));
  return { said, alert };
}

describe("spoken alerts", () => {
  it("reads only notices that arrive after the app opened, once", () => {
    const { said, alert } = setup();
    expect(alert([notice("a")], "en", false, true)).toBe(0); // there at start: remembered, not read
    expect(alert([notice("b"), notice("a")], "en", false, true)).toBe(1);
    expect(said).toHaveLength(1);
    expect(said[0]!.text).toContain("GH₵50.00");
    expect(alert([notice("b"), notice("a")], "en", false, true)).toBe(0);
    expect(said).toHaveLength(1);
  });

  it("never reads amounts while balances are hidden", () => {
    const { said, alert } = setup();
    alert([], "en", true, true);
    alert([notice("a")], "en", true, true);
    expect(said[0]!.text).not.toMatch(/GH₵|50/);
  });

  it("off, read, demo or while the assistant talks: remembered but never read later", () => {
    const { said, alert } = setup();
    alert([], "en", false, true);
    alert([notice("a"), notice("r", { read: true }), notice("d", { demo: true })], "en", false, false);
    alert([notice("a"), notice("r", { read: true }), notice("d", { demo: true })], "en", false, true);
    expect(said).toHaveLength(0);
  });

  it("several at once: oldest first, two in full, then how many more", () => {
    const text = spokenText([notice("1"), notice("2"), notice("3"), notice("4")], true, false);
    const title = noticeText(notice("x"), true, false).title;
    expect(text.split(title).length - 1).toBe(2);
    expect(text).toMatch(/And 2 more\.$/);
    expect(spokenText([notice("1"), notice("2"), notice("3")], false, false)).toMatch(/Ne 1 bio\.$/);
  });

  it("Twi is never read with another language's voice: no Twi voice, nothing said", () => {
    const { alert } = setup(false);
    alert([], "tw", false, true);
    expect(alert([notice("a")], "tw", false, true)).toBe(0);
  });
});
