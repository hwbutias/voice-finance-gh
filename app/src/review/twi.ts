/**
 * Twi review pack (PRD LANG: "validate with native speakers"). Every Twi string the
 * screens show, next to its English, as rows a reviewer can mark up in a spreadsheet;
 * then a check that turns their sheet back into corrections the app uses.
 *
 * Rows are one of:
 * - "text": a plain string. The reviewer's correction replaces it.
 * - "template": a sentence with gaps like {name} or {amount} filled in by the app. The
 *   correction must keep exactly the same gaps; the app fills them the same way.
 * - "developer": a sentence chosen by logic (one/many, with or without a reference...).
 *   Shown as an example; a correction is passed to a developer to apply by hand.
 *
 * Nothing here decides what Twi is right: it only carries the reviewer's words safely.
 */

export type RowKind = "text" | "template" | "developer";

export type ReviewRow = {
  id: string;
  /** Where it appears, for the reviewer: the first part of the id. */
  area: string;
  kind: RowKind;
  en: string;
  tw: string;
  /** The gaps the app fills ("template" rows), e.g. ["name", "amount"]. */
  gaps: string[];
};

/** Corrections from a reviewed sheet, kept in the app (app/src/review/tw-review.json). */
export type TwiReview = {
  /** Rows the reviewer passed unchanged. */
  approved: string[];
  /**
   * id → the reviewer's Twi ("text" and "template" rows only). In templates the gaps are
   * numbered by position ({0}, {1}), because the built app shortens parameter names.
   */
  changed: Record<string, string>;
  /** When the sheet was checked (ISO date). */
  checkedAt: string | null;
};

export const EMPTY_REVIEW: TwiReview = { approved: [], changed: {}, checkedAt: null };

type Fn = (...args: unknown[]) => unknown;

/** "(name, amount) => `Pay ${amount} to ${name}`" → its parameter names and, if it's only a template, its text. */
export function readTemplate(fn: Fn): { params: string[]; text: string | null } {
  const source = fn.toString().trim();
  const head = /^(?:function\s*\w*\s*)?\(?\s*([\w\s,]*?)\s*\)?\s*(?:=>|\{)/.exec(source);
  const params = (head?.[1] ?? "")
    .split(",")
    .map((p) => p.trim())
    .filter((p) => p !== "");
  // Plain template only: `...${param}...` with nothing but parameter names in the gaps.
  const body = /=>\s*`((?:[^`\\]|\\.)*)`\s*;?\s*$/s.exec(source)?.[1];
  if (body === undefined) return { params, text: null };
  let plain = true;
  const text = body.replace(/\$\{\s*([^}]*?)\s*\}/g, (_m, expr: string) => {
    if (!params.includes(expr)) plain = false;
    return `{${expr}}`;
  });
  return { params, text: plain ? text.replace(/\\`/g, "`").replace(/\\\$/g, "$") : null };
}

/**
 * Example output for a "developer" row: with {param} markers, and with every value 1 and 3
 * when that reads differently (one/many forms, or lines that only appear for a count).
 */
function example(fn: Fn, params: string[]): string {
  const call = (args: unknown[]) => {
    try {
      return String(fn(...args));
    } catch {
      return "";
    }
  };
  const marked = call(params.map((p) => `{${p}}`));
  const shown = [marked];
  for (const value of [1, 3]) {
    const text = call(params.map(() => value));
    if (text && !shown.some((s) => s.replace(/\{\w+\}/g, String(value)) === text)) shown.push(text);
  }
  const out = shown.filter((s) => s.trim() !== "").join("  /  ");
  return out || "(shown in the app only)";
}

/** Every string under `en` and `tw`, side by side. Both must have the same shape (they do: `tw: Strings`). */
export function reviewRows(en: unknown, tw: unknown, prefix = ""): ReviewRow[] {
  const rows: ReviewRow[] = [];
  const walk = (a: unknown, b: unknown, path: string) => {
    if (typeof a === "string" && typeof b === "string") {
      if (a === "" && b === "") return; // deliberately blank in both: nothing to review
      rows.push({ id: path, area: path.split(".")[0] ?? path, kind: "text", en: a, tw: b, gaps: [] });
    } else if (typeof a === "function" && typeof b === "function") {
      const ea = readTemplate(a as Fn);
      const tb = readTemplate(b as Fn);
      // Editable when the Twi is a plain sentence with gaps (the English may still choose one/many forms).
      const template = tb.text !== null;
      rows.push({
        id: path,
        area: path.split(".")[0] ?? path,
        kind: template ? "template" : "developer",
        en: ea.text ?? example(a as Fn, ea.params),
        tw: tb.text ?? example(b as Fn, tb.params),
        gaps: template ? tb.params : [],
      });
    } else if (a && b && typeof a === "object" && typeof b === "object") {
      for (const key of Object.keys(a)) walk((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key], path ? `${path}.${key}` : key);
    }
  };
  walk(en, tw, prefix);
  return rows;
}

/** Rows for text that isn't in the screen strings (notifications, spoken steps): examples, for a developer. */
export function exampleRow(id: string, en: string, tw: string): ReviewRow {
  return { id, area: id.split(".")[0] ?? id, kind: "developer", en, tw, gaps: [] };
}

// ---------------------------------------------------------------------------
// Applying a review to the app's strings

/** The Twi strings with the reviewer's corrections in place. Unknown ids and non-template functions are left alone. */
export function applyReview<T>(tw: T, review: TwiReview): T {
  if (Object.keys(review.changed).length === 0) return tw;
  const copy = (value: unknown, path: string): unknown => {
    const fix = review.changed[path];
    if (typeof value === "string") return fix ?? value;
    if (typeof value === "function") {
      if (fix === undefined) return value;
      return (...args: unknown[]) => fix.replace(/\{(\d+)\}/g, (m, i: string) => (Number(i) < args.length ? String(args[Number(i)]) : m));
    }
    if (Array.isArray(value)) return value.map((v, i) => copy(v, `${path}.${i}`));
    if (value && typeof value === "object") {
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, copy(v, path ? `${path}.${k}` : k)]));
    }
    return value;
  };
  return copy(tw, "") as T;
}

// ---------------------------------------------------------------------------
// The spreadsheet (CSV, UTF-8 with a byte-order mark so Excel shows ɛ and ɔ)

export const COLUMNS = ["id", "where", "kind", "gaps", "english", "twi_now", "twi_corrected", "status", "note", "reviewed_before"] as const;

const KIND_WORDS: Record<RowKind, string> = {
  text: "Change freely",
  template: "Keep every {gap}",
  developer: "Example: a developer applies changes",
};

export function cell(value: string): string {
  return /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** {name} gaps → {0}, {1} by position (stored form), and back (shown to reviewers). */
export const toPositions = (text: string, gaps: string[]) => text.replace(/\{(\w+)\}/g, (m, name: string) => (gaps.includes(name) ? `{${gaps.indexOf(name)}}` : m));
export const toNames = (text: string, gaps: string[]) => text.replace(/\{(\d+)\}/g, (m, i: string) => (gaps[Number(i)] ? `{${gaps[Number(i)]}}` : m));

/** The Twi the app shows now: the reviewer's earlier correction if there is one. */
export const currentTwi = (row: ReviewRow, review: TwiReview) => {
  const fix = review.changed[row.id];
  return fix === undefined ? row.tw : row.kind === "template" ? toNames(fix, row.gaps) : fix;
};

export function toCsv(rows: ReviewRow[], review: TwiReview = EMPTY_REVIEW): string {
  const done = new Set([...review.approved, ...Object.keys(review.changed)]);
  const lines = [COLUMNS.join(",")];
  for (const r of rows) {
    lines.push(
      [r.id, r.area, KIND_WORDS[r.kind], r.gaps.map((g) => `{${g}}`).join(" "), r.en, currentTwi(r, review), "", "", "", done.has(r.id) ? "yes" : ""].map(cell).join(","),
    );
  }
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}

/** RFC 4180 CSV (quotes, doubled quotes, newlines in quotes); a leading BOM is dropped. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const s = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((f) => f.trim() !== ""));
}

// ---------------------------------------------------------------------------
// Checking a returned sheet

export type Finding = { id: string; level: "error" | "warning" | "question" | "developer"; message: string };

export type CheckResult = {
  review: TwiReview;
  findings: Finding[];
  counts: { rows: number; approved: number; changed: number; questions: number; forDeveloper: number; untouched: number };
};

const gapsIn = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!);
/** Words that must survive a translation: PIN and other capitals, GH₵, numbers. */
const KEEP = /GH₵|\b[A-Z]{2,}\b|\d+/g;

/**
 * Read a returned sheet against the current rows. Status words (any case): blank or "ok"
 * passes the row; "changed" (or any text in twi_corrected) changes it; "question" lists it.
 * Errors keep a change out; warnings let it in but are worth a second look.
 */
export function checkSheet(csv: string, rows: ReviewRow[], today: string, earlier: TwiReview = EMPTY_REVIEW): CheckResult {
  const findings: Finding[] = [];
  const review: TwiReview = { approved: [], changed: {}, checkedAt: today };
  const byId = new Map(rows.map((r) => [r.id, r]));
  const table = parseCsv(csv);
  const header = (table[0] ?? []).map((h) => h.trim().toLowerCase());
  const col = (name: (typeof COLUMNS)[number]) => header.indexOf(name);
  const counts = { rows: 0, approved: 0, changed: 0, questions: 0, forDeveloper: 0, untouched: 0 };

  if (col("id") < 0 || col("twi_corrected") < 0 || col("status") < 0) {
    findings.push({ id: "-", level: "error", message: "This isn't the review sheet: the id, twi_corrected and status columns are missing." });
    return { review, findings, counts };
  }
  // twi_now is never edited, so if it no longer matches, saving damaged the letters
  // (Excel's plain "CSV" turns ɛ into "?" or "É›").
  const damaged =
    /�|[\u0080-\u009f]/.test(csv) ||
    (col("twi_now") >= 0 &&
      table.slice(1).some((line) => {
        const row = byId.get((line[col("id")] ?? "").trim());
        const now = row ? currentTwi(row, earlier) : null;
        return now !== null && /[ɛɔƐƆ]/.test(now) && (line[col("twi_now")] ?? "") !== now;
      }));
  if (damaged) {
    findings.push({ id: "-", level: "error", message: "Letters like ɛ and ɔ were damaged when the sheet was saved. Save it as \"CSV UTF-8\" (Excel) or download it as CSV (Google Sheets), then check again." });
    return { review, findings, counts };
  }

  for (const line of table.slice(1)) {
    const id = (line[col("id")] ?? "").trim();
    const row = byId.get(id);
    if (!row) {
      findings.push({ id, level: "error", message: "Not in the app any more (or the id was edited); skipped." });
      continue;
    }
    counts.rows++;
    const status = (line[col("status")] ?? "").trim().toLowerCase();
    const corrected = (line[col("twi_corrected")] ?? "").trim();
    const note = col("note") >= 0 ? (line[col("note")] ?? "").trim() : "";

    if (status.startsWith("question") || status === "?") {
      counts.questions++;
      findings.push({ id, level: "question", message: note || "The reviewer has a question." });
      continue;
    }
    const now = currentTwi(row, earlier);
    if (corrected === "" || corrected === now) {
      if (status.startsWith("chang")) {
        findings.push({ id, level: "error", message: "Marked changed, but twi_corrected is empty or the same as now." });
      } else if (status === "ok" || status === "approved" || status === "yes") {
        review.approved.push(id);
        counts.approved++;
      } else counts.untouched++;
      continue;
    }
    if (row.kind === "developer") {
      counts.forDeveloper++;
      findings.push({ id, level: "developer", message: `A developer should apply: "${corrected}"${note ? ` (${note})` : ""}` });
      continue;
    }
    const want = [...row.gaps].sort();
    const got = [...new Set(gapsIn(corrected))].sort();
    if (want.join() !== got.join()) {
      findings.push({ id, level: "error", message: `The gaps must be exactly ${want.map((g) => `{${g}}`).join(" ") || "none"}; found ${got.map((g) => `{${g}}`).join(" ") || "none"}. Not applied.` });
      continue;
    }
    const kept = new Set(now.match(KEEP) ?? []);
    const lost = [...kept].filter((w) => !corrected.includes(w));
    if (lost.length > 0) findings.push({ id, level: "warning", message: `"${lost.join('", "')}" is in the draft but not the correction. Check nothing important (like PIN or an amount) was dropped.` });
    if (corrected.length > Math.max(30, row.en.length * 1.6)) findings.push({ id, level: "warning", message: "Much longer than the English; check it fits on a small phone." });
    review.changed[id] = row.kind === "template" ? toPositions(corrected, row.gaps) : corrected;
    counts.changed++;
  }
  review.approved.sort();
  return { review, findings, counts };
}
