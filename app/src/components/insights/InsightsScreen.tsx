import { useEffect, useState, useSyncExternalStore } from "react";
import { ArrowLeft, Download, Info, Repeat, TriangleAlert, Volume2, X } from "lucide-react";
import { IN_CATEGORIES, INSIGHT_PERIODS, OUT_CATEGORIES, statementCsv, type InsightPeriod, type CategoryTotal, type InsightCategory, type InsightGap, type Totals } from "../../../../src/insights.js";
import { formatCedis, subtract, type Pesewas } from "../../../../src/money.js";
import type { InsightsBackend, MovementRow, PeriodData } from "../../insights/store";
import type { Language, Strings } from "../../i18n";
import { summaryText } from "../../insights/answers";
import { BrowserVoice, sayIn, type SpeechOutput } from "../../voice/voice-out";
import type { SpeechInput } from "../../voice/speech";
import { InsightsAsk, maySpeak } from "./InsightsAsk";
import { dayLabel } from "../../business/messages";
import { ICON } from "../icon";
import { Money } from "../Money";

type Props = { store: InsightsBackend; t: Strings; language: Language; hidden: boolean; onBack: () => void; voice?: SpeechOutput; speech?: SpeechInput; question?: string | null };

/** Save one period's payments as a CSV file on this device. */
export function downloadStatement(data: PeriodData, t: Strings): void {
  const corrections = new Map(data.movements.map((m) => [m.id, m.category]));
  const csv = statementCsv(data.movements, corrections, data.summary.range, { ...t.insights.statement, category: t.insights.categories });
  const url = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `statement-${data.summary.range.from}-to-${data.summary.range.to}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

/** INS-001: where the money went, from the user's own records. */
export function InsightsScreen({ store, t, language, hidden, onBack, voice: voiceIn, speech, question = null }: Props) {
  const [voice] = useState<SpeechOutput>(() => voiceIn ?? new BrowserVoice());
  const { period, summary, movements, loaded, error } = useSyncExternalStore(store.subscribe, store.getState);
  const s = t.insights;
  const [editing, setEditing] = useState<MovementRow | null>(null);
  useEffect(() => void store.load(), [store]);
  const cat = (c: InsightCategory) => s.categories[c];
  const money = (p: Pesewas) => (hidden ? "GH₵ ••••••" : formatCedis(p));
  const onAction = async (action: { kind: "statement" | "show"; period: InsightPeriod }) => {
    if (action.period !== period) await store.load(action.period);
    if (action.kind === "statement") {
      const data = await store.periodData(action.period);
      if (data) downloadStatement(data, t);
    }
  };

  return (
    <div className="flex h-full flex-col bg-canvas">
      <header className="flex items-center gap-2 px-3 pt-3 pb-2">
        <button type="button" onClick={onBack} aria-label={s.back} className="grid size-12 place-items-center rounded-full hover:bg-line/60 focus-visible:outline-2 focus-visible:outline-accent">
          <ArrowLeft {...ICON} size={22} />
        </button>
        <h1 className="flex-1 text-base font-semibold">{s.title}</h1>
      </header>
      <main className="flex-1 overflow-y-auto pb-8">
        <div role="group" aria-label={s.periodsLabel} className="flex gap-2 px-5">
          {INSIGHT_PERIODS.map((p) => (
            <button
              key={p}
              type="button"
              aria-pressed={period === p}
              onClick={() => void store.load(p)}
              className={`min-h-10 flex-1 rounded-full text-sm font-medium ${period === p ? "bg-brand text-white dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]" : "border border-line bg-surface text-ink"}`}
            >
              {s.periods[p]}
            </button>
          ))}
        </div>
        <InsightsAsk store={store} t={t} language={language} hidden={hidden} voice={voice} {...(speech ? { speech } : {})} question={question} onAction={(a) => void onAction(a)} />

        {!loaded || !summary ? (
          <p className="px-5 py-8 text-center text-muted" role="status">
            {t.loading}
          </p>
        ) : (
          <>
            <p className="mt-3 px-5 text-xs text-muted">
              {dayLabel(summary.range.from)} – {dayLabel(summary.range.to)}
            </p>
            <section aria-label={`${s.moneyIn} / ${s.moneyOut}`} className="mx-5 mt-2 rounded-2xl glass p-4">
              <div className="grid grid-cols-2 gap-3">
                <Tile label={s.moneyIn} amount={summary.totals.moneyIn} before={summary.previous?.moneyIn ?? null} count={summary.totals.countIn} t={t} hidden={hidden} />
                <Tile label={s.moneyOut} amount={summary.totals.moneyOut} before={summary.previous?.moneyOut ?? null} count={summary.totals.countOut} t={t} hidden={hidden} />
              </div>
              <TotalsLines totals={summary.totals} t={t} money={money} />
            </section>

            {summary.unusual.length > 0 && (
              <section aria-label={s.unusualTitle} className="mx-5 mt-4 rounded-2xl border border-warning/40 bg-warning/5 p-4">
                <h2 className="flex items-center gap-2 text-sm font-semibold">
                  <TriangleAlert {...ICON} size={16} className="text-warning" />
                  {s.unusualTitle}
                </h2>
                <ul className="mt-2 space-y-2 text-sm">
                  {summary.unusual.map((u) => (
                    <li key={u.kind === "large_payment" ? u.movementId : u.category}>
                      {u.kind === "large_payment"
                        ? s.largePayment(`${u.name ?? s.someone} (${dayLabel(u.on)})`, money(u.amount), money(u.typical))
                        : s.categoryUp(cat(u.category), money(u.amount), money(u.previous))}
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-muted">{s.unusualNote}</p>
              </section>
            )}

            <section aria-label={s.spendingTitle} className="mx-5 mt-5">
              <h2 className="text-sm font-semibold">{s.spendingTitle}</h2>
              {summary.spending.length === 0 ? <p className="mt-1 text-sm text-muted">{s.spendingEmpty}</p> : <Bars rows={summary.spending} t={t} money={money} showChange={summary.previous !== null} />}
            </section>

            {summary.income.length > 0 && (
              <section aria-label={s.incomeTitle} className="mx-5 mt-5">
                <h2 className="text-sm font-semibold">{s.incomeTitle}</h2>
                <Bars rows={summary.income} t={t} money={money} showChange={summary.previous !== null} />
              </section>
            )}

            {summary.people.length > 0 && (
              <section aria-label={s.peopleTitle} className="mx-5 mt-5">
                <h2 className="text-sm font-semibold">{s.peopleTitle}</h2>
                <ul className="mt-2 divide-y divide-line rounded-2xl glass">
                  {summary.people.map((p) => (
                    <li key={p.name} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{p.name}</span>
                        <span className="text-xs text-muted">{s.count(p.count)}</span>
                      </span>
                      <span className="money">{money(p.amount)}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {summary.recurring.length > 0 && (
              <section aria-label={s.recurringTitle} className="mx-5 mt-5">
                <h2 className="text-sm font-semibold">{s.recurringTitle}</h2>
                <ul className="mt-2 divide-y divide-line rounded-2xl glass">
                  {summary.recurring.map((r) => (
                    <li key={`${r.name}-${r.category}`} className="flex gap-3 px-4 py-2.5 text-sm">
                      <Repeat {...ICON} size={16} className="mt-0.5 shrink-0 text-muted" />
                      <span className="min-w-0">
                        <span className="block font-medium">
                          {r.name} · {cat(r.category)}
                        </span>
                        <span className="text-xs text-muted">{s.recurringLine(money(r.typical), r.typicalDay, r.months)}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {summary.gaps.length > 0 && (
              <section aria-label={s.gapsTitle} className="mx-5 mt-5">
                <h2 className="text-sm font-semibold">{s.gapsTitle}</h2>
                <ul className="mt-2 space-y-1.5">
                  {summary.gaps.map((g) => (
                    <li key={g.kind} className="flex gap-2 text-sm text-muted">
                      <Info {...ICON} size={16} className="mt-0.5 shrink-0" />
                      {gapText(g, t, money)}
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <p className="mx-5 mt-3 text-xs text-muted">{s.scope}</p>

            <div className="mx-5 mt-4 grid gap-2">
              {maySpeak(language, hidden, voice) && (
                <button type="button" onClick={() => sayIn(voice, summaryText(summary, period, t), language)} className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-line bg-surface px-4 font-medium">
                  <Volume2 {...ICON} size={18} />
                  {s.readAloud}
                </button>
              )}
              <button
                type="button"
                onClick={() => void store.periodData(period).then((d) => d && downloadStatement(d, t))}
                className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-brand px-4 font-medium text-white dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]"
              >
                <Download {...ICON} size={18} />
                {s.download}
              </button>
              <p className="text-xs text-muted">{s.downloadHint}</p>
            </div>

            <section aria-label={s.paymentsTitle} className="mt-5">
              <h2 className="px-5 text-sm font-semibold">{s.paymentsTitle}</h2>
              <ul className="mx-5 mt-2 divide-y divide-line rounded-2xl glass">
                {movements.map((m) => (
                  <li key={m.id} className={`px-4 py-3 ${m.status === "done" ? "" : "opacity-70"}`}>
                    <div className="flex items-start gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{m.counterparty ?? m.accountName}</p>
                        <p className="text-xs text-muted">
                          {dayLabel(m.at.slice(0, 10))} · {m.accountName}
                          {m.status !== "done" ? ` · ${m.status === "pending" ? s.pending : s.failed}` : ""}
                          {m.demo ? ` · ${s.demo}` : ""}
                        </p>
                        <button
                          type="button"
                          onClick={() => setEditing(m)}
                          aria-label={s.changeCategory(m.counterparty ?? m.accountName)}
                          className="mt-1 min-h-8 rounded-full border border-line px-2.5 text-xs font-medium"
                        >
                          {cat(m.category)}
                          {m.corrected ? ` · ${s.corrected}` : ""}
                        </button>
                      </div>
                      <Money amount={(m.direction === "in" ? m.amount : -m.amount) as Pesewas} signed hidden={hidden} className={`font-semibold ${m.direction === "in" ? "text-success" : ""}`} />
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}
        {error && !editing && (
          <p role="alert" className="mx-5 mt-3 rounded-xl border border-error/30 bg-error/5 p-3 text-sm text-error">
            {error}
          </p>
        )}
      </main>
      {editing && <CategorySheet store={store} t={t} movement={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function Tile({ label, amount, before, count, t, hidden }: { label: string; amount: Pesewas; before: Pesewas | null; count: number; t: Strings; hidden: boolean }) {
  const s = t.insights;
  const diff = before === null ? null : subtract(amount, before);
  return (
    <div>
      <p className="text-xs text-muted">{label}</p>
      <Money amount={amount} hidden={hidden} className="text-xl font-semibold" />
      <p className="text-xs text-muted">{s.count(count)}</p>
      {diff !== null && !hidden && <p className="text-xs text-muted">{s.vsBefore(changeText(diff, t))}</p>}
    </div>
  );
}

function TotalsLines({ totals, t, money }: { totals: Totals; t: Strings; money: (p: Pesewas) => string }) {
  const s = t.insights;
  return (
    <dl className="mt-3 space-y-1 border-t border-line pt-3 text-sm">
      <div className="flex justify-between gap-2">
        <dt>{s.fees}</dt>
        <dd className="money">{money(totals.fees)}</dd>
      </div>
      {totals.moved > 0 && (
        <div className="flex justify-between gap-2">
          <dt>
            {s.moved}
            <span className="block text-xs text-muted">{s.movedNote}</span>
          </dt>
          <dd className="money">{money(totals.moved)}</dd>
        </div>
      )}
    </dl>
  );
}

const changeText = (diff: Pesewas, t: Strings) => (diff === 0 ? t.insights.same : diff > 0 ? t.insights.up(formatCedis(diff)) : t.insights.down(formatCedis(-diff as Pesewas)));

/** Ranked horizontal bars, one hue, biggest first, each with its amount and change written out. */
function Bars({ rows, t, money, showChange }: { rows: CategoryTotal[]; t: Strings; money: (p: Pesewas) => string; showChange: boolean }) {
  const top = Math.max(...rows.map((r) => r.amount), 1);
  return (
    <ul className="mt-2 space-y-3">
      {rows.map((r) => (
        <li key={r.category}>
          <div className="flex justify-between gap-2 text-sm">
            <span>{t.insights.categories[r.category]}</span>
            <span className="money font-medium">{money(r.amount)}</span>
          </div>
          <div aria-hidden className="mt-1 h-2 rounded-full bg-line">
            <div className="h-2 rounded-full bg-brand dark:bg-accent" style={{ width: `${Math.max(2, Math.round((r.amount / top) * 100))}%` }} />
          </div>
          <p className="mt-0.5 text-xs text-muted">
            {t.insights.count(r.count)}
            {showChange ? ` · ${t.insights.vsBefore(changeText(subtract(r.amount, r.previous), t))}` : ""}
          </p>
        </li>
      ))}
    </ul>
  );
}

function gapText(g: InsightGap, t: Strings, money: (p: Pesewas) => string): string {
  const s = t.insights.gaps;
  switch (g.kind) {
    case "pending":
      return s.pending(g.count, money(g.amount));
    case "failed":
      return s.failed(g.count);
    case "starts_after":
      return s.starts_after(dayLabel(g.day));
    default:
      return s[g.kind];
  }
}

function CategorySheet({ store, t, movement, onClose }: { store: InsightsBackend; t: Strings; movement: MovementRow; onClose: () => void }) {
  const s = t.insights;
  const [choice, setChoice] = useState<InsightCategory>(movement.category);
  const [busy, setBusy] = useState(false);
  const { error } = useSyncExternalStore(store.subscribe, store.getState);
  const options = (movement.direction === "in" ? IN_CATEGORIES : OUT_CATEGORIES).filter((c) => c !== "savings" || movement.kind === "own_transfer");
  const save = async (category: InsightCategory | null) => {
    setBusy(true);
    const ok = await store.correct(movement.id, category);
    setBusy(false);
    if (ok) onClose();
  };
  const who = movement.counterparty ?? movement.accountName;
  return (
    <div className="absolute inset-0 z-30 flex items-end bg-black/40" role="dialog" aria-modal="true" aria-labelledby="category-title">
      <div className="max-h-[90%] w-full overflow-y-auto rounded-t-3xl bg-surface px-5 pt-5 pb-6">
        <div className="flex items-start justify-between gap-2">
          <h2 id="category-title" className="text-lg font-semibold">
            {s.changeCategory(who)}
          </h2>
          <button type="button" onClick={onClose} aria-label={s.close} className="grid size-10 place-items-center rounded-full text-muted">
            <X {...ICON} size={20} />
          </button>
        </div>
        <p className="text-sm text-muted">
          {dayLabel(movement.at.slice(0, 10))} · {formatCedis(movement.amount)}
        </p>
        <fieldset className="mt-3">
          <legend className="sr-only">{s.categoryLabel}</legend>
          <div className="grid grid-cols-2 gap-2">
            {options.map((c) => (
              <label key={c} className={`flex min-h-11 items-center gap-2 rounded-xl border px-3 text-sm ${choice === c ? "border-brand dark:border-accent" : "border-line"}`}>
                <input type="radio" name="insight-category" checked={choice === c} onChange={() => setChoice(c)} />
                {s.categories[c]}
              </label>
            ))}
          </div>
        </fieldset>
        {error && (
          <p role="alert" className="mt-3 rounded-xl border border-error/30 bg-error/5 p-3 text-sm text-error">
            {error}
          </p>
        )}
        <button
          type="button"
          disabled={busy || choice === movement.category}
          onClick={() => void save(choice)}
          className="mt-4 min-h-12 w-full rounded-xl bg-brand px-4 font-medium text-white disabled:opacity-50 dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]"
        >
          {s.save}
        </button>
        {movement.corrected && (
          <button type="button" disabled={busy} onClick={() => void save(null)} className="mt-2 min-h-11 w-full rounded-xl border border-line font-medium">
            {s.undo} ({s.categories[movement.ruleCategory]})
          </button>
        )}
      </div>
    </div>
  );
}
