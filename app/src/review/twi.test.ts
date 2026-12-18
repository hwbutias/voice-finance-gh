import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { STRINGS, TWI_DRAFT } from "../i18n";
import { packRows } from "./pack";
import { TW_REVIEW } from "./tw-review";
import { applyReview, checkSheet, parseCsv, readTemplate, reviewRows, toCsv, type ReviewRow } from "./twi";

const en = {
  title: "Send money",
  list: ["One", "Two"],
  pay: (name: string, amount: string) => `Pay ${amount} to ${name}`,
  count: (n: number) => (n === 1 ? "1 payment" : `${n} payments`),
};
const tw = {
  title: "Soma sika",
  list: ["Baako", "Mmienu"],
  pay: (name: string, amount: string) => `Tua ${amount} ma ${name}`,
  count: (n: number) => (n === 1 ? "sika 1" : `sika ${n}`),
};

const sheet = (rows: ReviewRow[], edit: Record<string, { twi_corrected?: string; status?: string; note?: string }>) => {
  const table = parseCsv(toCsv(rows));
  const header = table[0]!;
  const at = (name: string) => header.indexOf(name);
  for (const line of table.slice(1)) {
    const e = edit[line[0]!];
    if (!e) continue;
    if (e.twi_corrected !== undefined) line[at("twi_corrected")] = e.twi_corrected;
    if (e.status !== undefined) line[at("status")] = e.status;
    if (e.note !== undefined) line[at("note")] = e.note;
  }
  return table.map((l) => l.map((f) => (/[",\n]/.test(f) ? `"${f.replace(/"/g, '""')}"` : f)).join(",")).join("\n");
};

describe("Twi review pack", () => {
  it("reads plain templates and their gaps, and spots logic", () => {
    expect(readTemplate(tw.pay as never)).toEqual({ params: ["name", "amount"], text: "Tua {amount} ma {name}" });
    expect(readTemplate(tw.count as never).text).toBeNull();
  });

  it("lists every string side by side, with the kind of change allowed", () => {
    const rows = reviewRows(en, tw);
    expect(rows.map((r) => [r.id, r.kind])).toEqual([
      ["title", "text"],
      ["list.0", "text"],
      ["list.1", "text"],
      ["pay", "template"],
      ["count", "developer"],
    ]);
    expect(rows[3]!.gaps).toEqual(["name", "amount"]);
    expect(rows[4]!.en).toBe("{n} payments  /  1 payment"); // both forms shown
  });

  it("round-trips the sheet through CSV with commas, quotes, new lines and ɛ ɔ", () => {
    const rows = reviewRows({ a: 'Say "yes", then\nwait' }, { a: "Ka sɛ “aane”, na twɛn, ɔno" });
    const csv = toCsv(rows);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    const back = parseCsv(csv);
    expect(back[1]![4]).toBe('Say "yes", then\nwait');
    expect(back[1]![5]).toBe("Ka sɛ “aane”, na twɛn, ɔno");
  });

  it("checks a returned sheet: passes, changes, gaps, questions and developer rows", () => {
    const rows = reviewRows(en, tw);
    const csv = sheet(rows, {
      title: { status: "OK" },
      "list.0": { twi_corrected: "Biako", status: "Changed" },
      "list.1": { status: "Question", note: "Is this the number or the order?" },
      pay: { twi_corrected: "Fa {amount} ma {name}", status: "changed" },
      count: { twi_corrected: "sika {n} pɛ" },
    });
    const r = checkSheet(csv, rows, "2026-12-17");
    expect(r.review.approved).toEqual(["title"]);
    expect(r.review.changed).toEqual({ "list.0": "Biako", pay: "Fa {1} ma {0}" }); // gaps stored by position
    expect(r.findings.map((f) => [f.id, f.level])).toEqual([
      ["list.1", "question"],
      ["count", "developer"],
    ]);
    expect(r.counts).toMatchObject({ approved: 1, changed: 2, questions: 1, forDeveloper: 1 });

    const fixed = applyReview(tw, r.review);
    expect(fixed.list).toEqual(["Biako", "Mmienu"]);
    expect(fixed.pay("Ama", "GH₵5.00")).toBe("Fa GH₵5.00 ma Ama");
    expect(fixed.count(3)).toBe("sika 3"); // developer rows are never changed by the sheet
    expect(tw.list[0]).toBe("Baako"); // the draft itself is untouched
  });

  it("keeps out a change with missing or extra gaps, and warns about dropped words", () => {
    const rows = reviewRows({ a: "Never share your PIN", pay: en.pay }, { a: "Nka wo PIN nkyerɛ obiara", pay: tw.pay });
    const r = checkSheet(sheet(rows, { pay: { twi_corrected: "Tua {amount}" }, a: { twi_corrected: "Nka wo ahintasɛm nkyerɛ obiara" } }), rows, "d");
    expect(r.review.changed).toEqual({ a: "Nka wo ahintasɛm nkyerɛ obiara" });
    expect(r.findings.find((f) => f.id === "pay")?.level).toBe("error");
    expect(r.findings.find((f) => f.id === "a")).toMatchObject({ level: "warning", message: expect.stringContaining("PIN") });
  });

  it("refuses a damaged sheet, an edited id, and 'changed' with nothing in it", () => {
    const rows = reviewRows(en, tw);
    const good = sheet(rows, {});
    const twiRows = reviewRows({ a: "Send" }, { a: "Soma ɛ" });
    expect(checkSheet(sheet(twiRows, {}).replace("Soma ɛ", "Soma ?"), twiRows, "d").findings[0]?.message).toMatch(/CSV UTF-8/);
    expect(checkSheet(good.replace("Soma sika", "Soma sika\u009b"), rows, "d").findings[0]?.message).toMatch(/CSV UTF-8/);
    expect(checkSheet(sheet(twiRows, {}), twiRows, "d").findings).toEqual([]);
    expect(checkSheet("hello,world\n", rows, "d").findings[0]?.level).toBe("error");
    const r = checkSheet(sheet(rows, { title: { status: "changed" } }).replace("\nlist.0,", "\nlist.9,"), rows, "d");
    expect(r.findings.map((f) => [f.id, f.level])).toEqual([
      ["title", "error"],
      ["list.9", "error"],
    ]);
  });

  describe("the real pack", () => {
    const rows = packRows();

    it("has every screen string once, with Twi for each", () => {
      expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length);
      expect(rows.length).toBeGreaterThan(1000);
      expect(rows.filter((r) => r.tw.trim() === "").map((r) => r.id)).toEqual([]);
      expect(rows.some((r) => r.id.startsWith("notifications_text.payment_failed"))).toBe(true);
      expect(rows.some((r) => r.id === "spoken_signup.code")).toBe(true);
      expect(rows.find((r) => r.id === "assistant_replies.dispute_handoff")?.en).toMatch(/only your network or bank/);
      expect(rows.filter((r) => r.id.startsWith("assistant_replies.")).length).toBeGreaterThan(40);
    });

    it("matches the sheet in docs/twi-review (run npm run twi:export after changing screen text)", () => {
      const saved = readFileSync(new URL("../../../docs/twi-review/twi-review.csv", import.meta.url), "utf8");
      expect(saved === toCsv(rows, TW_REVIEW), "docs/twi-review/twi-review.csv is out of date: run npm run twi:export").toBe(true);
    });

    it("applies a reviewer's correction to the app's own strings", () => {
      const row = rows.find((r) => r.id === "onboarding.codeDemo")!;
      expect(row.kind).toBe("template");
      const r = checkSheet(sheet(rows, { "onboarding.codeDemo": { twi_corrected: "Nhwɛsoɔ: SMS biara nni hɔ. Wo code: {code}." }, "onboarding.next": { twi_corrected: "Kɔ so" } }), rows, "d");
      expect(r.findings).toEqual([]);
      const fixed = applyReview(TWI_DRAFT, r.review);
      expect(fixed.onboarding.codeDemo("123456")).toBe("Nhwɛsoɔ: SMS biara nni hɔ. Wo code: 123456.");
      expect(fixed.onboarding.next).toBe("Kɔ so");
      expect(fixed.onboarding.start).toBe(TWI_DRAFT.onboarding.start);
      expect(STRINGS.tw.onboarding.next).toBe(TWI_DRAFT.onboarding.next); // nothing reviewed yet
    });
  });
});
