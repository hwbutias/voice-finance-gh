import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { applyListening, checkListening, LISTENED_WORDS, listeningCsv, type SentenceCase } from "./listening";
import { parseCsv } from "./twi";

const repo = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");
const kitText = repo("eval/understanding-cases.json");
const kit = JSON.parse(kitText) as { cases: SentenceCase[] };

/** "sɛn" also matches the way the rules write it: s(ɛ|e)n or s(?:ɛ|e)n. */
const pattern = (token: string) =>
  new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ɛ/g, "(?:ɛ|\\((?:\\?:)?ɛ\\|e\\))").replace(/ɔ/g, "(?:ɔ|\\((?:\\?:)?ɔ\\|o\\))"), "i");

describe("the listening sheet (decision 4)", () => {
  it("every listed word is still in the code that listens for it", () => {
    const missing = LISTENED_WORDS.flatMap((w) => w.twi.split(" ").filter((t) => !pattern(t).test(repo(w.file))).map((t) => `${w.id}: "${t}" not in ${w.file}`));
    expect(missing).toEqual([]);
    expect(new Set(LISTENED_WORDS.map((w) => w.id)).size).toBe(LISTENED_WORDS.length);
  });

  it("matches docs/twi-review/twi-listening.csv (run npm run twi:listening-export)", () => {
    expect(repo("docs/twi-review/twi-listening.csv") === listeningCsv(LISTENED_WORDS, kit.cases), "run npm run twi:listening-export").toBe(true);
  });

  it("has the Twi and mixed test sentences, with what each should mean", () => {
    const rows = parseCsv(listeningCsv(LISTENED_WORDS, kit.cases));
    const airtime = rows.find((r) => r[0] === "tw-airtime")!;
    expect(airtime.slice(1, 4)).toEqual(["sentence", "Tɔ airtime cedis 10 ma me", "airtime purchase, GH₵10, for me"]);
    expect(rows.some((r) => r[0] === "en-cancel")).toBe(false);
  });

  it("reads a returned sheet: rewritten sentences and extra ways go to the test kit, word changes to a developer", () => {
    const rows = parseCsv(listeningCsv(LISTENED_WORDS, kit.cases));
    const header = rows[0]!;
    const set = (id: string, name: string, value: string) => (rows.find((r) => r[0] === id)![header.indexOf(name)] = value);
    set("tw-airtime", "twi_corrected", "Tɔ airtime sidi 10 ma me");
    set("tw-airtime", "other_ways", "Ma me airtime cedis 10; Tɔ cedis 10 airtime ma me");
    set("tw-balance", "status", "OK");
    set("send.soma", "other_ways", "somaa");
    set("cancel.gyae", "status", "Question");
    set("cancel.gyae", "note", "People also say 'twa mu'");
    const csv = rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(",")).join("\n");

    const result = checkListening(csv, LISTENED_WORDS, kit.cases);
    expect(result.errors).toEqual([]);
    expect(result.corrected).toEqual({ "tw-airtime": "Tɔ airtime sidi 10 ma me" });
    expect(result.approved).toEqual(["tw-balance"]);
    expect(result.forDeveloper.map((f) => f.id)).toEqual(["send.soma", "cancel.gyae"]);

    const after = applyListening(kit, result);
    expect(after.cases.find((c) => c.id === "tw-airtime")).toMatchObject({ text: "Tɔ airtime sidi 10 ma me", draft_text: "Tɔ airtime cedis 10 ma me", reviewed: true });
    expect(after.cases.find((c) => c.id === "tw-balance")?.reviewed).toBe(true);
    const extra = after.cases.filter((c) => c.id.startsWith("tw-airtime-r"));
    expect(extra.map((c) => [c.id, c.text])).toEqual([["tw-airtime-r1", "Ma me airtime cedis 10"], ["tw-airtime-r2", "Tɔ cedis 10 airtime ma me"]]);
    expect(extra[0]!.expect).toEqual(kit.cases.find((c) => c.id === "tw-airtime")!.expect);
  });

  it("refuses a sheet with changed ids or missing columns", () => {
    expect(checkListening("id,part\nx,word\n", LISTENED_WORDS, kit.cases).errors[0]?.id).toBe("(file)");
    const csv = listeningCsv(LISTENED_WORDS, kit.cases).replace("tw-airtime", "tw-airtime-edited");
    expect(checkListening(csv, LISTENED_WORDS, kit.cases).errors).toEqual([{ id: "tw-airtime-edited", message: "Unknown sentence id (was it edited?)." }]);
  });

  it("saving with no changes leaves the test kit file exactly as it is", () => {
    const none = { corrected: {}, approved: [], extraWays: [], forDeveloper: [], errors: [] };
    expect(JSON.stringify(applyListening(kit, none), null, 1)).toBe(kitText); // the file has no final newline
  });
});
