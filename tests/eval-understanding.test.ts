/** The test kit for choosing a speech service and an AI provider (docs/DECISIONS-NEEDED.md, 3 and 5). */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createDemoInterpreter } from "../src/server/demo-interpreter.js";
import type { Interpreter } from "../src/server/assistant.js";
import { aiProblem, parseTranscripts, readingScript, report, runCases, scoreCase, wordErrorRate, words, type CaseFile } from "../src/eval/understanding.js";

const file = JSON.parse(readFileSync(new URL("../eval/understanding-cases.json", import.meta.url), "utf8")) as CaseFile;
const demo = createDemoInterpreter();
const one = (id: string) => file.cases.find((c) => c.id === id)!;

describe("the case file", () => {
  it("has unique ids, all three languages, and the demo accounts", () => {
    const ids = file.cases.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const lang of ["en", "tw", "mixed"]) expect(file.cases.some((c) => c.language === lang)).toBe(true);
    expect(file.accounts.map((a) => a.id)).toContain("mtn-momo-main");
    expect(file.about).toMatch(/UNREVIEWED/);
  });
});

describe("word error rate", () => {
  it("is 0 for the same words, ignoring case and punctuation, and keeps Twi letters", () => {
    expect(wordErrorRate("Fa sidi 20 kɔma Ama.", "fa sidi 20 kɔma ama")).toBe(0);
    expect(words("Mɛpɛ sɛ GH₵50!")).toEqual(["mɛpɛ", "sɛ", "cedis", "50"]);
  });
  it("counts substitutions, deletions and insertions against the words said", () => {
    expect(wordErrorRate("send ama 20 cedis", "send amma 20 cedis")).toBe(0.25);
    expect(wordErrorRate("send ama 20 cedis", "send 20 cedis")).toBe(0.25);
    expect(wordErrorRate("send ama 20 cedis", "please send ama 20 cedis now")).toBe(0.5);
    expect(wordErrorRate("", "")).toBe(0);
  });
});

describe("transcripts", () => {
  it("reads id,transcript lines, with a header, quotes and commas inside", () => {
    const t = parseTranscripts('id,transcript\nen-send-name,"Send Ama, 20 cedis"\n\ntw-balance,me sika sen\n');
    expect([...t]).toEqual([["en-send-name", "Send Ama, 20 cedis"], ["tw-balance", "me sika sen"]]);
  });
});

describe("scoring", () => {
  it("passes a request the rules understand completely", async () => {
    expect(await scoreCase(demo, file.accounts, one("en-send-phone"))).toMatchObject({ outcome: "correct", intentCorrect: true, mismatches: [] });
  });

  it("names what was wrong when a transcript mishears the amount", async () => {
    const r = await scoreCase(demo, file.accounts, one("en-send-name"), "Send Ama 200 cedis");
    expect(r).toMatchObject({ outcome: "wrong", intentCorrect: true });
    expect(r.mismatches).toEqual(["amount_minor: expected 2000, got 20000"]);
  });

  it("counts a proposal our own rules refuse as unclear, never as correct", async () => {
    const bad: Interpreter = { kind: "ai", interpret: async () => ({ ok: true, proposal: { intent: "money_transfer", amount_cedis: "-5" } }) };
    expect((await scoreCase(bad, file.accounts, one("en-send-name"))).outcome).toBe("unclear");
    const down: Interpreter = { kind: "ai", interpret: async () => ({ ok: false, reason: "unavailable" }) };
    expect(await scoreCase(down, file.accounts, one("en-send-name"))).toMatchObject({ outcome: "unclear", mismatches: ["interpreter: unavailable"] });
  });

  it("checks how many requests one message holds", async () => {
    expect((await scoreCase(demo, file.accounts, one("en-multi"))).outcome).toBe("correct");
    const r = await scoreCase(demo, file.accounts, one("en-multi"), "Send Ama 100 cedis");
    expect(r.mismatches).toContain("requests: expected 2, got 1");
  });

  it("a speech run keeps word error rates and lists clips with no transcript", async () => {
    const run = await runCases(demo, file, "Test service", new Map([["en-send-phone", "send 5 cedis to 0558800487"], ["tw-balance", "me sika sen"]]));
    expect(run.results).toHaveLength(2);
    expect(run.results[0]).toMatchObject({ outcome: "correct", wer: 0 });
    expect(run.results[1]!.wer).toBeCloseTo(1 / 3);
    expect(run.missing).toHaveLength(file.cases.length - 2);
    expect(report(run)).toContain("Word error rate");
    expect(report(run)).toContain("| Mixed | 0 | — | — | — | — |");
  });

  it("the keyword baseline report has a row per language", async () => {
    const text = report(await runCases(demo, file, "Baseline"));
    for (const row of ["| English |", "| Twi |", "| Mixed |", "| **All** |"]) expect(text).toContain(row);
  });
});

describe("cost safety", () => {
  it("never runs a paid AI without the explicit flag and a key", () => {
    expect(aiProblem(["--ai", "claude"], { ANTHROPIC_API_KEY: "x" })).toMatch(/allow-ai-cost/);
    expect(aiProblem(["--ai", "claude", "--allow-ai-cost"], {})).toMatch(/not set/);
    expect(aiProblem(["--ai", "claude", "--allow-ai-cost"], { ANTHROPIC_API_KEY: "x" })).toBeNull();
  });
});

describe("recording script", () => {
  it("lists every case by id under its language", () => {
    const s = readingScript(file);
    for (const c of file.cases) expect(s).toContain(`\`${c.id}\`: ${c.text}`);
    expect(s).toContain("## Mixed English and Twi");
  });
});
