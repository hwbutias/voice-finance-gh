/**
 * The listening side of the Twi review (decision 4): the Twi words the free keyword rules listen
 * for, and the Twi and mixed sentences in the understanding test kit (eval/understanding-cases.json).
 * Screen text is in twi-review.csv; this is twi-listening.csv.
 *
 * A reviewer corrects the spelling, adds other ways people really say it, and rewrites test
 * sentences as a person would say them. Corrected sentences and extra ways of saying them go
 * into the test kit (--write). Keyword changes are listed for a developer: they change the rules.
 */

import { cell, parseCsv } from "./twi";

/** Where each word is listened for, so a test can check the list is still true. */
export type ListenedWord = { id: string; twi: string; meaning: string; usedFor: string; file: string };

const DI = "src/server/demo-interpreter.ts";
const AG = "src/agent-commands.ts";
const BU = "src/business-commands.ts";
const IN = "src/insight-commands.ts";

export const LISTENED_WORDS: ListenedWord[] = [
  { id: "send.soma", twi: "soma", meaning: "send", usedFor: "Sending money", file: DI },
  { id: "send.koma", twi: "kɔma", meaning: "give to (send to someone)", usedFor: "Sending money", file: DI },
  { id: "send.mepe", twi: "mɛpɛ sɛ", meaning: "I want to", usedFor: "Telling Twi from English", file: DI },
  { id: "pay.tua", twi: "tua", meaning: "pay (a bill)", usedFor: "Paying bills", file: DI },
  { id: "buy.to", twi: "tɔ", meaning: "buy", usedFor: "Airtime and data", file: DI },
  { id: "self.ma_me", twi: "ma me", meaning: "for me", usedFor: "Airtime for yourself", file: DI },
  { id: "balance.sika_sen", twi: "sika sɛn", meaning: "how much money", usedFor: "Balance questions", file: DI },
  { id: "balance.sika_ahe", twi: "sika ahe", meaning: "how much money", usedFor: "Balance questions", file: DI },
  { id: "cash_out.yi_sika", twi: "yi sika", meaning: "take money out (withdraw)", usedFor: "Cash at an agent", file: DI },
  { id: "cash_in.de_sika_gu", twi: "de sika gu", meaning: "put money in (deposit)", usedFor: "Agent mode", file: AG },
  { id: "cancel.gyae", twi: "gyae", meaning: "stop / cancel", usedFor: "Cancelling; pausing rules", file: DI },
  { id: "rules.mmara", twi: "mmara", meaning: "rule", usedFor: "Automatic transfer rules", file: DI },
  { id: "rules.nyinaa", twi: "nyinaa", meaning: "all", usedFor: "Stop all rules", file: DI },
  { id: "rules.san_so", twi: "san sɔ", meaning: "turn back on", usedFor: "Resuming a rule", file: DI },
  { id: "rules.sesa", twi: "sesa", meaning: "change", usedFor: "Changing a rule", file: DI },
  { id: "route.cheapest", twi: "ka a ɛsua", meaning: "the lowest fee", usedFor: "Cheapest account", file: DI },
  { id: "scam.woadaadaa_me", twi: "wɔadaadaa me", meaning: "I have been cheated (scammed)", usedFor: "Scam reports", file: DI },
  { id: "scam.nnaadaa", twi: "nnaadaa", meaning: "cheating (scam)", usedFor: "Scam reports", file: DI },
  { id: "dispute.mfomso", twi: "mfomsoɔ", meaning: "mistake (wrong transfer)", usedFor: "Wrong-transfer complaints", file: DI },
  { id: "dispute.san_de_koma", twi: "san de kɔma", meaning: "give it back", usedFor: "Wrong-transfer complaints", file: DI },
  { id: "question.sen", twi: "sɛn", meaning: "how much", usedFor: "Questions about past money", file: IN },
  { id: "period.bosome", twi: "bosome a atwam", meaning: "last month", usedFor: "Questions about past money", file: IN },
  { id: "period.nnawotwe", twi: "nnawɔtwe", meaning: "week", usedFor: "Questions about past money", file: IN },
  { id: "summary.nhwehwemu", twi: "nhwehwɛmu", meaning: "summary / review", usedFor: "Insights", file: IN },
  { id: "received.nsa_aka", twi: "nsa aka", meaning: "received", usedFor: "Insights", file: IN },
  { id: "category.akwantu", twi: "akwantu", meaning: "travel / transport", usedFor: "Insights and Business", file: IN },
  { id: "category.asore", twi: "asɔre", meaning: "church", usedFor: "Insights categories", file: IN },
  { id: "category.adeto", twi: "adetɔ", meaning: "shopping", usedFor: "Insights categories", file: IN },
  { id: "mother.ena", twi: "ɛna", meaning: "mother", usedFor: "Insights (money sent to mother)", file: IN },
  { id: "business.kyerew", twi: "kyerɛw", meaning: "write down (record)", usedFor: "Business records", file: BU },
  { id: "business.amanneebo", twi: "amanneɛbɔ", meaning: "report", usedFor: "Business reports", file: BU },
  { id: "business.sika_ankasa", twi: "sika ankasa", meaning: "cash (actual money)", usedFor: "Business records", file: BU },
  { id: "business.de_me_ka", twi: "de me ka", meaning: "owes me", usedFor: "Money owed to a business", file: BU },
  { id: "agent.bo_me_amannee", twi: "bɔ me amanneɛ", meaning: "let me know (alert me)", usedFor: "Agent float alerts", file: AG },
  // Numbers, read only next to "cedis" or "sidi" (e.g. "cedis aduonum" = 50).
  ...(
    [
      ["baako", 1], ["mmienu", 2], ["mmiɛnsa", 3], ["ɛnan", 4], ["enum", 5], ["nsia", 6], ["nson", 7], ["nwɔtwe", 8], ["nkron", 9], ["du", 10],
      ["aduonu", 20], ["aduasa", 30], ["aduanan", 40], ["aduonum", 50], ["aduosia", 60], ["aduoson", 70], ["aduowɔtwe", 80], ["aduokron", 90],
      ["ɔha", 100], ["ahanu", 200], ["ahaasa", 300], ["ahanan", 400], ["ahanum", 500], ["apem", 1000],
    ] as const
  ).map(([twi, n]) => ({ id: `number.${n}`, twi, meaning: String(n), usedFor: "Amounts in words (with cedis)", file: DI })),
];

export type SentenceCase = { id: string; language: string; text: string; expect: Record<string, unknown>; note?: string; reviewed?: boolean; draft_text?: string };

export const LISTENING_COLUMNS = ["id", "part", "twi_now", "meaning", "used_for", "twi_corrected", "other_ways", "status", "note"] as const;

/** What a test sentence should be understood as, in plain words. */
export function meaningOf(expect: Record<string, unknown>): string {
  const parts = [String(expect.intent).replace(/_/g, " ")];
  if (typeof expect.amount_minor === "number") parts.push(`GH₵${expect.amount_minor / 100}`);
  const r = expect.recipient as { type?: string; name?: string; e164?: string } | undefined;
  if (r?.type === "contact_name") parts.push(`to ${r.name}`);
  else if (r?.type === "self") parts.push("for me");
  else if (r?.type === "phone_number") parts.push(`to ${r.e164}`);
  return parts.join(", ");
}

export function listeningCsv(words: ListenedWord[], cases: SentenceCase[]): string {
  const lines = [LISTENING_COLUMNS.join(",")];
  for (const w of words) lines.push([w.id, "word", w.twi, w.meaning, w.usedFor, "", "", "", ""].map(cell).join(","));
  for (const c of cases.filter((x) => x.language !== "en")) {
    lines.push([c.id, "sentence", c.text, meaningOf(c.expect), c.note ?? "", "", "", c.reviewed ? "OK" : "", ""].map(cell).join(","));
  }
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}

export type ListeningResult = {
  /** Test-kit sentences to replace: id → the reviewer's sentence. */
  corrected: Record<string, string>;
  /** Test-kit sentences that passed as written. */
  approved: string[];
  /** New ways to say a test sentence: become new cases with the same expected result. */
  extraWays: Array<{ id: string; text: string }>;
  /** For a developer: keyword changes and questions. */
  forDeveloper: Array<{ id: string; message: string }>;
  errors: Array<{ id: string; message: string }>;
};

/** Read a returned listening sheet. Nothing is saved here. */
export function checkListening(csv: string, words: ListenedWord[], cases: SentenceCase[]): ListeningResult {
  const out: ListeningResult = { corrected: {}, approved: [], extraWays: [], forDeveloper: [], errors: [] };
  const [header, ...rows] = parseCsv(csv).filter((r) => r.some((c) => c.trim() !== ""));
  const col = (name: (typeof LISTENING_COLUMNS)[number]) => header?.indexOf(name) ?? -1;
  if (!header || LISTENING_COLUMNS.some((c) => col(c) < 0)) return { ...out, errors: [{ id: "(file)", message: `Columns missing; expected ${LISTENING_COLUMNS.join(", ")}.` }] };
  const ways = (s: string) => s.split(/\s*[;\n]\s*/).map((x) => x.trim()).filter(Boolean);
  for (const row of rows) {
    const get = (name: (typeof LISTENING_COLUMNS)[number]) => (row[col(name)] ?? "").trim();
    const id = get("id");
    const status = get("status").toLowerCase();
    const corrected = get("twi_corrected");
    const other = ways(get("other_ways"));
    const note = get("note");
    if (get("part") === "word") {
      if (!words.some((w) => w.id === id)) {
        out.errors.push({ id, message: "Unknown word id (was it edited?)." });
        continue;
      }
      if (corrected || other.length) out.forDeveloper.push({ id, message: `Change the rules: ${[corrected && `spelling "${corrected}"`, other.length && `also listen for ${other.map((o) => `"${o}"`).join(", ")}`].filter(Boolean).join("; ")}.` });
      if (status === "question" || (note && !corrected && !other.length)) out.forDeveloper.push({ id, message: `Reviewer: ${note || "(question with no note)"}` });
      continue;
    }
    const c = cases.find((x) => x.id === id);
    if (!c) {
      out.errors.push({ id, message: "Unknown sentence id (was it edited?)." });
      continue;
    }
    if (status === "question") out.forDeveloper.push({ id, message: `Reviewer: ${note || "(question with no note)"}` });
    if (corrected && corrected !== c.text) out.corrected[id] = corrected;
    else if (status === "ok" && !c.reviewed) out.approved.push(id);
    for (const text of other) out.extraWays.push({ id, text });
  }
  return out;
}

/** The test kit with a review applied: replaced sentences keep their draft; extra ways are new cases. */
export function applyListening<T extends { cases: SentenceCase[] }>(file: T, result: ListeningResult): T {
  const cases = file.cases.map((c) => {
    const fix = result.corrected[c.id];
    if (fix) return { ...c, text: fix, draft_text: c.draft_text ?? c.text, reviewed: true };
    if (result.approved.includes(c.id)) return { ...c, reviewed: true };
    return c;
  });
  for (const { id, text } of result.extraWays) {
    const base = cases.find((c) => c.id === id)!;
    if (cases.some((c) => c.text === text)) continue;
    let n = 1;
    while (cases.some((c) => c.id === `${id}-r${n}`)) n++;
    cases.push({ id: `${id}-r${n}`, language: base.language, text, expect: base.expect, note: `Another way to say ${id}, from the Twi review.`, reviewed: true });
  }
  return { ...file, cases };
}
