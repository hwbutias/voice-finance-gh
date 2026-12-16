/**
 * Answers to business questions, from the owner's own records (no AI, no
 * network). Questions only read. "Record…" only fills in the form; the owner saves.
 */

import type { EntryCategory, EntryKind, PaymentMethod } from "../../../src/business.js";
import type { BusinessCommand } from "../../../src/business-commands.js";
import { invoiceLabel, outstandingByCustomer } from "../../../src/business-invoices.js";
import { owedInvoices, reportRange, type ReportPeriod } from "../../../src/business-reports.js";
import { summarizeBusiness } from "../../../src/business.js";
import { add, formatCedis, ZERO, type Pesewas } from "../../../src/money.js";
import type { Strings } from "../i18n";
import { dayLabel } from "./messages";
import type { BusinessState } from "./store";

export type EntryPrefill = { kind: EntryKind; amount: Pesewas | null; category: EntryCategory | null; method: PaymentMethod | null };

export type BusinessReply = {
  text: string;
  /** What to say aloud (null: show only). */
  speak: string | null;
  action: { kind: "record"; prefill: EntryPrefill } | { kind: "report"; period: ReportPeriod } | null;
};

const reply = (text: string, action: BusinessReply["action"] = null): BusinessReply => ({ text, speak: text, action });

export function answerBusinessCommand(command: BusinessCommand, state: Pick<BusinessState, "entries" | "invoices" | "customers">, t: Strings, now: Date): BusinessReply {
  const a = t.business.ask;
  const g = t.business;
  const nameOf = (id: string) => state.customers.find((c) => c.id === id)?.name ?? "—";

  switch (command.kind) {
    case "sales": {
      const s = summarizeBusiness(state.entries, reportRange(command.period, now), now);
      return reply(a.sales(a.periods[command.period], formatCedis(s.sales), s.salesCount));
    }
    case "expenses": {
      const s = summarizeBusiness(state.entries, reportRange(command.period, now), now);
      const on = command.category ? g.categories[command.category].toLowerCase() : null;
      if (!command.category) return reply(a.expenses(a.periods[command.period], formatCedis(s.expenses), s.expensesCount, null));
      const row = s.expensesByCategory.find((c) => c.category === command.category);
      const count = state.entries.filter((e) => e.kind === "expense" && e.voidedAt === null && e.category === command.category && e.occurredOn >= s.range.from && e.occurredOn <= s.range.to).length;
      return reply(a.expenses(a.periods[command.period], formatCedis(row?.amount ?? ZERO), count, on));
    }
    case "net": {
      const s = summarizeBusiness(state.entries, reportRange(command.period, now), now);
      const notes = s.gaps.flatMap((gap) => (gap.kind === "no_expenses" ? [a.noExpensesNote] : gap.kind === "days_without_records" ? [a.missingDays(gap.days)] : []));
      return reply([a.net(a.periods[command.period], formatCedis(s.net), formatCedis(s.sales), formatCedis(s.expenses)), ...notes].join(" "));
    }
    case "owed": {
      const balances = outstandingByCustomer(state.invoices, state.entries, now);
      if (balances.length === 0) return reply(a.owedNone);
      const total = balances.reduce((sum, b) => add(sum, b.outstanding), ZERO);
      return reply(a.owed(formatCedis(total), balances.map((b) => `${nameOf(b.customerId)} ${formatCedis(b.outstanding)}`).join(", ")));
    }
    case "overdue": {
      const late = owedInvoices(state.invoices, state.entries, now).filter((x) => x.state.overdue);
      if (late.length === 0) return reply(a.overdueNone);
      return reply(a.overdue(late.length, late.map((x) => a.overdueLine(invoiceLabel(x.invoice.number), nameOf(x.invoice.customerId), formatCedis(x.state.outstanding), dayLabel(x.invoice.dueOn))).join("; ")));
    }
    case "record": {
      const on = command.category ? g.categories[command.category].toLowerCase() : null;
      return reply(a.record(command.entryKind === "sale" ? a.aSale : a.anExpense, command.amount ? formatCedis(command.amount) : null, on), {
        kind: "record",
        prefill: { kind: command.entryKind, amount: command.amount, category: command.category, method: command.method },
      });
    }
    case "report":
      return reply(a.report(a.periods[command.period]), { kind: "report", period: command.period });
    case "unknown":
      return { text: a.help, speak: null, action: null };
  }
}
