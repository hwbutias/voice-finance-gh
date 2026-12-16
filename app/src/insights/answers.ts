/**
 * Answers to questions about your money (INS-001 part 2), from your own records
 * only (no AI, no network beyond the dev server). Every answer that gives a
 * total also says what it may be missing.
 */

import { matchPayee, type InsightCommand } from "../../../src/insight-commands.js";
import { type InsightGap, type InsightPeriod, type InsightSummary, type Movement } from "../../../src/insights.js";
import { add, formatCedis, ZERO, type Pesewas } from "../../../src/money.js";
import type { Strings } from "../i18n";
import type { MovementRow, PeriodData } from "./store";

export type InsightReply = {
  text: string;
  /** Null: show only. */
  speak: string | null;
  action: { kind: "statement"; period: InsightPeriod } | { kind: "show"; period: InsightPeriod } | null;
};

const sum = (list: readonly { amount: Pesewas }[]) => list.reduce<Pesewas>((s, m) => add(s, m.amount), ZERO);

/** Short notes on what a total may be missing (pending, records starting part-way, DEMO). */
export function gapNotes(gaps: readonly InsightGap[], t: Strings): string[] {
  const g = t.insights.gaps;
  return gaps.flatMap((gap) =>
    gap.kind === "pending" ? [g.pending(gap.count, formatCedis(gap.amount))] : gap.kind === "starts_after" ? [g.starts_after(gap.day)] : gap.kind === "demo" ? [g.demo] : [],
  );
}

/** A spoken-length summary of one period. */
export function summaryText(s: InsightSummary, period: InsightPeriod, t: Strings): string {
  const a = t.insights.ask;
  const top = s.spending[0];
  const parts = [a.summary(a.periods[period], formatCedis(s.totals.moneyIn), formatCedis(s.totals.moneyOut), formatCedis(s.totals.fees))];
  if (top) parts.push(a.topCategory(t.insights.categories[top.category], formatCedis(top.amount)));
  if (s.previous) parts.push(a.comparedOut(formatCedis(s.previous.moneyOut)));
  if (s.unusual.length) parts.push(a.unusualCount(s.unusual.length));
  return [...parts, ...gapNotes(s.gaps, t)].join(" ");
}

/** The question is lower-cased when parsed; show names the way people write them. */
const titleCase = (words: string) => words.replace(/(^|\s)(\p{L})/gu, (_, space: string, letter: string) => space + letter.toUpperCase());

export function answerInsightCommand(command: InsightCommand, data: PeriodData | null, t: Strings): InsightReply {
  const a = t.insights.ask;
  const reply = (text: string, action: InsightReply["action"] = null): InsightReply => ({ text, speak: text, action });
  if (command.kind === "unknown") return { text: a.help, speak: null, action: null };
  if (command.kind === "statement") return reply(a.statement(a.periods[command.period]), { kind: "statement", period: command.period });
  if (!data) return { text: a.failed, speak: null, action: null };

  const { summary, movements } = data;
  const when = a.periods[command.period];
  const notes = gapNotes(summary.gaps, t);
  const withNotes = (text: string, list = notes) => reply([text, ...list].join(" "), { kind: "show", period: command.period });
  const done = movements.filter((m) => m.status === "done");
  const inProgress = movements.filter((m) => m.status === "pending");
  // For one person or one category, only that person's or category's payments in progress matter.
  const otherNotes = gapNotes(summary.gaps.filter((g) => g.kind !== "pending"), t);
  const pendingNote = (rows: readonly Movement[]) => (rows.length ? [a.pendingTo(rows.length, formatCedis(sum(rows)))] : []);

  switch (command.kind) {
    case "paid_to": {
      const matched = matchPayee(done, command.who);
      const pending = pendingNote(matchPayee(inProgress, command.who));
      const demo = matched.some((m) => m.demo) ? [t.insights.gaps.demo] : [];
      if (matched.length === 0) return withNotes(a.paidToNone(titleCase(command.who), when), [...pending, ...otherNotes.filter((n) => n !== t.insights.gaps.demo)]);
      const names = [...new Set(matched.map((m) => m.counterparty!))].join(", ");
      return withNotes(a.paidTo(names, when, formatCedis(sum(matched)), matched.length), [...pending, ...demo]);
    }
    case "spent": {
      if (!command.category) return withNotes(a.spent(when, formatCedis(summary.totals.moneyOut), summary.totals.countOut, null));
      const inCategory = (m: MovementRow) => m.direction === "out" && m.category === command.category;
      const rows: MovementRow[] = done.filter(inCategory);
      return withNotes(a.spent(when, formatCedis(sum(rows)), rows.length, t.insights.categories[command.category].toLowerCase()), [
        ...pendingNote(inProgress.filter(inCategory)),
        ...otherNotes,
      ]);
    }
    case "received":
      return withNotes(a.received(when, formatCedis(summary.totals.moneyIn), summary.totals.countIn), [a.receivedScope, ...notes]);
    case "fees":
      return withNotes(a.fees(when, formatCedis(summary.totals.fees)));
    case "unusual":
      if (summary.unusual.length === 0) return withNotes(a.unusualNone(when), []);
      return withNotes(
        [
          a.unusualSome(summary.unusual.length, when),
          ...summary.unusual.map((u) =>
            u.kind === "large_payment"
              ? t.insights.largePayment(u.name ?? t.insights.someone, formatCedis(u.amount), formatCedis(u.typical))
              : t.insights.categoryUp(t.insights.categories[u.category], formatCedis(u.amount), formatCedis(u.previous)),
          ),
        ].join(" "),
        [],
      );
    case "recurring":
      if (summary.recurring.length === 0) return withNotes(a.recurringNone, []);
      return withNotes(a.recurring(summary.recurring.slice(0, 4).map((r) => a.recurringLine(r.name, formatCedis(r.typical))).join("; ")), []);
    case "summary":
      return reply(summaryText(summary, command.period, t), { kind: "show", period: command.period });
  }
}
