import { useState, useSyncExternalStore } from "react";
import { Download, Volume2 } from "lucide-react";
import { businessReport, entriesCsv, REPORT_PERIODS, reportRange, type ReportPeriod } from "../../../../src/business-reports.js";
import { formatCedis, type Pesewas } from "../../../../src/money.js";
import { dayLabel } from "../../business/messages";
import type { BusinessBackend } from "../../business/store";
import type { Language, Strings } from "../../i18n";
import { BrowserVoice, canSayIn, sayIn, type SpeechOutput } from "../../voice/voice-out";
import { ICON } from "../icon";

type Props = { store: BusinessBackend; t: Strings; language: Language; period: ReportPeriod; onPeriod: (p: ReportPeriod) => void; voice?: SpeechOutput };

/** A report for a period, compared with the one before, and the records to download. */
export function ReportTab({ store, t, language, period, onPeriod, voice: voiceIn }: Props) {
  const { profile, entries, invoices, customers } = useSyncExternalStore(store.subscribe, store.getState);
  const [voice] = useState<SpeechOutput>(() => voiceIn ?? new BrowserVoice());
  const r = t.business.report;
  const g = t.business;
  const now = new Date();
  const report = businessReport(entries, invoices, reportRange(period, now), now);
  const { summary: s, previous: p } = report;
  const prevEmpty = p.gaps.some((gap) => gap.kind === "no_records");
  const range = (x: { from: string; to: string }) => r.range(dayLabel(x.from), dayLabel(x.to));

  const download = () => {
    // The BOM lets Excel read names with Twi letters correctly.
    const blob = new Blob(["﻿" + entriesCsv(entries, invoices, customers, report.range)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${(profile?.name ?? "business").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "")}-records-${report.range.from}-to-${report.range.to}.csv`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1_000);
  };

  const Row = ({ label, now: value, before }: { label: string; now: Pesewas; before: Pesewas }) => (
    <div className="flex justify-between gap-2 py-1">
      <dt>{label}</dt>
      <dd className="money text-right">
        <span className="font-semibold">{formatCedis(value)}</span>
        {!prevEmpty && <span className="block text-xs text-muted">{formatCedis(before)}</span>}
      </dd>
    </div>
  );

  return (
    <>
      <div role="group" aria-label={g.periodsLabel} className="flex gap-2 overflow-x-auto px-5 pt-4">
        {REPORT_PERIODS.map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={period === k}
            onClick={() => onPeriod(k)}
            className={`min-h-10 shrink-0 rounded-full px-4 text-sm font-medium ${period === k ? "bg-brand text-white dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]" : "border border-line bg-surface text-ink"}`}
          >
            {r.periods[k]}
          </button>
        ))}
      </div>

      <section aria-label={r.tab} className="mx-5 mt-4 rounded-2xl glass p-4">
        <p className="text-sm font-medium">{range(report.range)}</p>
        <p className="text-xs text-muted">{prevEmpty ? r.noPrevious : r.compared(range(p.range))}</p>
        <dl className="mt-3 text-sm">
          <Row label={g.sales} now={s.sales} before={p.sales} />
          <Row label={g.expenses} now={s.expenses} before={p.expenses} />
          <div className="border-t border-line pt-1">
            <Row label={g.net} now={s.net} before={p.net} />
          </div>
        </dl>
        <p className="mt-1 text-xs text-muted">{g.netNote}</p>
        {s.gaps.length > 0 && (
          <ul className="mt-2 space-y-1 text-sm text-muted">
            {s.gaps.map((gap) => (
              <li key={gap.kind} className={gap.kind === "no_expenses" ? "font-medium text-warning" : ""}>
                {gap.kind === "days_without_records" ? g.gaps.days(gap.days) : gap.kind === "cancelled" ? g.gaps.cancelled(gap.count) : g.gaps[gap.kind]}
              </li>
            ))}
          </ul>
        )}
      </section>

      {s.expensesByCategory.length > 0 && (
        <section className="mx-5 mt-4">
          <h2 className="text-sm font-semibold">{g.spentOn}</h2>
          <ul className="mt-1 space-y-1 text-sm">
            {s.expensesByCategory.map((c) => (
              <li key={c.category} className="flex justify-between">
                <span>{g.categories[c.category]}</span>
                <span className="money">{formatCedis(c.amount)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="mx-5 mt-4">
        <h2 className="text-sm font-semibold">{r.invoicesTitle}</h2>
        <ul className="money mt-1 space-y-1 text-sm">
          <li>{r.issued(report.invoices.issued, formatCedis(report.invoices.issuedTotal))}</li>
          {report.invoices.collected > 0 && <li>{r.collected(formatCedis(report.invoices.collected))}</li>}
          <li>{r.owedNow(formatCedis(report.invoices.owedNow), formatCedis(report.invoices.overdueNow))}</li>
        </ul>
      </section>

      <div className="mt-4 grid gap-2 px-5">
        <button type="button" onClick={download} className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-brand px-4 font-medium text-white dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]">
          <Download {...ICON} size={18} />
          {r.download}
        </button>
        <p className="text-xs text-muted">{r.downloadHint}</p>
        {canSayIn(voice, language) && (
          <button
            type="button"
            onClick={() => sayIn(voice, r.spoken(t.business.ask.periods[period], formatCedis(s.sales), formatCedis(s.expenses), formatCedis(s.net)), language)}
            className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-line font-medium"
          >
            <Volume2 {...ICON} size={18} />
            {r.readAloud}
          </button>
        )}
      </div>
    </>
  );
}
