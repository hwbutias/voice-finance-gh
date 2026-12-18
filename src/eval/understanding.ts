/**
 * Test kit for decisions 3 (Twi speech service) and 5 (AI provider) in
 * docs/DECISIONS-NEEDED.md: score any interpreter, and any speech service's
 * transcripts, against one fixed set of English, Twi and mixed requests
 * (eval/understanding-cases.json).
 *
 * Understanding is scored through the same path as the live assistant: the
 * interpreter proposes, then checkRequests (our own rules) checks it. A
 * proposal our rules refuse counts as "unclear", not as a pass.
 */
import { checkRequests, type AccountHint, type Interpreter } from "../server/assistant.js";
import type { ValidatedIntent } from "../intent.js";

export type Language = "en" | "tw" | "mixed";

export type ExpectedRecipient =
  | { type: "phone_number"; e164: string }
  | { type: "contact_name"; name: string }
  | { type: "self" }
  | { type: string; [k: string]: unknown };

export type Case = {
  id: string;
  language: Language;
  text: string;
  expect: { intent: string; amount_minor?: number; recipient?: ExpectedRecipient; source_account_id?: string };
  /** How many requests the message holds (default 1). The first is compared with `expect`. */
  expect_requests?: number;
  note?: string;
  /** Set when a native speaker has checked the sentence (twi:listening-check --write). */
  reviewed?: boolean;
  /** The draft sentence a native speaker replaced. */
  draft_text?: string;
};

export type CaseFile = { about: string; accounts: AccountHint[]; cases: Case[] };

export type CaseResult = {
  id: string;
  language: Language;
  /** What was understood from (the transcript of the speech service, or the case text). */
  heard: string;
  outcome: "correct" | "wrong" | "unclear";
  intentCorrect: boolean;
  /** Fields that didn't match, e.g. "amount_minor: expected 2000, got 200". */
  mismatches: string[];
  /** Word error rate of the transcript against the case text (speech runs only). */
  wer?: number;
};

/** Score one case: `heard` is the case text itself, or a speech service's transcript of it. */
export async function scoreCase(interpreter: Interpreter, accounts: readonly AccountHint[], c: Case, heard = c.text): Promise<CaseResult> {
  const base = { id: c.id, language: c.language, heard };
  const outcome = await interpreter.interpret({ text: heard, accounts });
  if (!outcome.ok) return { ...base, outcome: "unclear", intentCorrect: false, mismatches: [`interpreter: ${outcome.reason}`] };
  const checked = checkRequests(outcome.proposal, accounts.map((a) => a.id));
  if (!checked.ok) return { ...base, outcome: "unclear", intentCorrect: false, mismatches: checked.detail.slice(0, 3) };
  const mismatches = compare(c, checked.intents);
  const first = checked.intents[0]!;
  return { ...base, outcome: mismatches.length === 0 ? "correct" : "wrong", intentCorrect: first.intent === c.expect.intent, mismatches };
}

function compare(c: Case, intents: readonly ValidatedIntent[]): string[] {
  const out: string[] = [];
  const want = c.expect_requests ?? 1;
  if (intents.length !== want) out.push(`requests: expected ${want}, got ${intents.length}`);
  const got = intents[0]!;
  if (got.intent !== c.expect.intent) out.push(`intent: expected ${c.expect.intent}, got ${got.intent}`);
  if (c.expect.amount_minor !== undefined && got.amountMinor !== c.expect.amount_minor) {
    out.push(`amount_minor: expected ${c.expect.amount_minor}, got ${got.amountMinor ?? "none"}`);
  }
  if (c.expect.source_account_id !== undefined && got.sourceAccountId !== c.expect.source_account_id) {
    out.push(`source: expected ${c.expect.source_account_id}, got ${got.sourceAccountId ?? "none"}`);
  }
  if (c.expect.recipient !== undefined) {
    const problem = recipientProblem(c.expect.recipient, got.recipient);
    if (problem) out.push(problem);
  }
  return out;
}

function recipientProblem(want: ExpectedRecipient, got: ValidatedIntent["recipient"]): string | null {
  const shown = (r: ValidatedIntent["recipient"]) =>
    r === null ? "none" : r.type === "phone_number" ? `phone ${r.e164}` : r.type === "contact_name" ? `name ${r.name}` : r.type;
  if (got === null || got.type !== want.type) return `recipient: expected ${want.type}, got ${shown(got)}`;
  if (want.type === "phone_number" && got.type === "phone_number" && got.e164 !== want.e164) return `recipient: expected ${want.e164}, got ${got.e164}`;
  if (want.type === "contact_name" && got.type === "contact_name" && got.name.trim().toLowerCase() !== String(want.name).toLowerCase()) {
    return `recipient: expected name ${String(want.name)}, got ${got.name}`;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Speech: word error rate of a transcript against what was said
// ---------------------------------------------------------------------------

/** Lower case, Twi letters kept, punctuation dropped, "GH₵"/"₵" read as "cedis". */
export function words(text: string): string[] {
  return text
    .toLowerCase()
    .normalize("NFC")
    .replace(/gh₵|₵/g, " cedis ")
    .replace(/[^\p{L}\p{N}\s+]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);
}

/** Word error rate: (substitutions + deletions + insertions) / words said. 0 is perfect. */
export function wordErrorRate(reference: string, hypothesis: string): number {
  const ref = words(reference);
  const hyp = words(hypothesis);
  if (ref.length === 0) return hyp.length === 0 ? 0 : 1;
  let prev = Array.from({ length: hyp.length + 1 }, (_, j) => j);
  for (let i = 1; i <= ref.length; i++) {
    const row = [i];
    for (let j = 1; j <= hyp.length; j++) {
      const cost = ref[i - 1] === hyp[j - 1] ? 0 : 1;
      row.push(Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + cost));
    }
    prev = row;
  }
  return prev[hyp.length]! / ref.length;
}

/**
 * Transcripts from a speech service, one per line: `<case id>,<transcript>`
 * (a header line `id,transcript` is allowed; the transcript may contain commas).
 */
export function parseTranscripts(csv: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of csv.split(/\r?\n/)) {
    const comma = line.indexOf(",");
    if (comma < 0) continue;
    const id = line.slice(0, comma).trim();
    const text = line.slice(comma + 1).trim().replace(/^"(.*)"$/, "$1");
    if (id === "" || id === "id") continue;
    out.set(id, text);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Running and reporting
// ---------------------------------------------------------------------------

export type Run = { label: string; results: CaseResult[]; missing: string[] };

/** Score every case. With transcripts, each case is understood from its transcript and its WER is kept. */
export async function runCases(interpreter: Interpreter, file: CaseFile, label: string, transcripts?: Map<string, string>): Promise<Run> {
  const results: CaseResult[] = [];
  const missing: string[] = [];
  for (const c of file.cases) {
    if (transcripts && !transcripts.has(c.id)) {
      missing.push(c.id);
      continue;
    }
    const heard = transcripts?.get(c.id) ?? c.text;
    const r = await scoreCase(interpreter, file.accounts, c, heard);
    results.push(transcripts ? { ...r, wer: wordErrorRate(c.text, heard) } : r);
  }
  return { label, results, missing };
}

const pct = (n: number, d: number) => (d === 0 ? "—" : `${Math.round((100 * n) / d)}%`);

/** A Markdown report: one row per language, then every case that wasn't fully correct. */
export function report(run: Run): string {
  const speech = run.results.some((r) => r.wer !== undefined);
  const lines = [`## ${run.label}`, ""];
  const head = ["Language", "Cases", "Fully correct", "Right intent", "Unclear (asked again)", ...(speech ? ["Word error rate"] : [])];
  lines.push(`| ${head.join(" | ")} |`, `|${head.map(() => "---").join("|")}|`);
  for (const lang of ["en", "tw", "mixed", "all"] as const) {
    const rs = run.results.filter((r) => lang === "all" || r.language === lang);
    const wer = !speech ? null : rs.length ? `${Math.round((100 * rs.reduce((s, r) => s + (r.wer ?? 0), 0)) / rs.length)}%` : "—";
    const name = { en: "English", tw: "Twi", mixed: "Mixed", all: "**All**" }[lang];
    lines.push(
      `| ${[name, rs.length, pct(rs.filter((r) => r.outcome === "correct").length, rs.length), pct(rs.filter((r) => r.intentCorrect).length, rs.length), pct(rs.filter((r) => r.outcome === "unclear").length, rs.length), ...(wer ? [wer] : [])].join(" | ")} |`,
    );
  }
  if (run.missing.length) lines.push("", `No transcript for: ${run.missing.join(", ")}.`);
  const misses = run.results.filter((r) => r.outcome !== "correct");
  if (misses.length) {
    lines.push("", "Not fully correct:", "");
    for (const r of misses) lines.push(`- \`${r.id}\` (${r.outcome}): ${r.mismatches.join("; ")}`);
  }
  return lines.join("\n");
}

/** Refuses a run that would spend AI credits unless it was asked for in so many words. */
export function aiProblem(argv: readonly string[], env: NodeJS.ProcessEnv): string | null {
  if (!argv.includes("--allow-ai-cost")) return "--ai spends API credits. Add --allow-ai-cost to confirm.";
  if (!env.ANTHROPIC_API_KEY) return "ANTHROPIC_API_KEY is not set.";
  return null;
}

/** What each speaker reads aloud, one clip per case, named by the case id. */
export function readingScript(file: CaseFile): string {
  const lines = [
    "# Recording script",
    "",
    "Read each line once, naturally, as you would ask the app. Save each clip as `<id>.wav`",
    "(for example `en-send-phone.wav`). Run every clip through the speech service being tested and",
    "put its transcripts in a CSV (`id,transcript`), then:",
    "",
    "    npm run eval:understanding -- --transcripts transcripts.csv --label \"<service name>\"",
    "",
    "Several speakers (women and men, different ages and regions) give fairer numbers. Twi and mixed",
    "lines are unreviewed drafts: have a native speaker check them first.",
    "",
  ];
  for (const lang of ["en", "tw", "mixed"] as const) {
    lines.push(`## ${{ en: "English", tw: "Twi", mixed: "Mixed English and Twi" }[lang]}`, "");
    for (const c of file.cases.filter((x) => x.language === lang)) lines.push(`- \`${c.id}\`: ${c.text}`);
    lines.push("");
  }
  return lines.join("\n");
}
