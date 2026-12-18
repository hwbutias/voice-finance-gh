/**
 * PRD: "Redact sensitive data before any external AI call." Phone numbers, account numbers,
 * meter and customer references (7 or more digits) are swapped for stand-ins such as [NUMBER_1]
 * before the words leave this server, and put back into the draft when it returns. Amounts
 * (6 digits or fewer) and names stay, because the AI needs them to understand the request.
 * Works for any AI provider: wrap it with withRedaction().
 */

import type { InterpretInput, InterpretOutcome, Interpreter } from "./assistant.js";

/** Ghana phone numbers written with spaces or dashes, then any other run of 7+ digits. */
const SENSITIVE = /(?<![\d+])(?:\+?233[\s-]?\d{2}[\s-]?\d{3}[\s-]?\d{4}|0\d{2}[\s-]?\d{3}[\s-]?\d{4}|\d{7,})(?!\d)/g;

export const REDACTION_NOTE =
  "Numbers such as [NUMBER_1] stand for phone, account or reference numbers hidden for privacy. Copy them exactly, brackets included, wherever that number belongs.";

export function redactNumbers(text: string): { text: string; restore: <T>(value: T) => T; hidden: number } {
  const originals: string[] = [];
  const redacted = text.replace(SENSITIVE, (match) => {
    originals.push(match);
    return `[NUMBER_${originals.length}]`;
  });
  const put = (s: string) => s.replace(/\[?NUMBER_(\d+)\]?/g, (whole, n: string) => originals[Number(n) - 1] ?? whole);
  const restore = <T,>(value: T): T => {
    if (typeof value === "string") return put(value) as T;
    if (Array.isArray(value)) return value.map(restore) as T;
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, restore(v)])) as T;
    return value;
  };
  return { text: redacted, restore, hidden: originals.length };
}

/** An interpreter that only ever sees the redacted words. */
export function withRedaction(inner: Interpreter): Interpreter {
  return {
    kind: inner.kind,
    async interpret(input: InterpretInput): Promise<InterpretOutcome> {
      const { text, restore } = redactNumbers(input.text);
      const outcome = await inner.interpret({ ...input, text });
      return outcome.ok ? { ok: true, proposal: restore(outcome.proposal) } : outcome;
    },
  };
}
