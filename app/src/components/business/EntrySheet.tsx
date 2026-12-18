import { useState, useSyncExternalStore } from "react";
import { X } from "lucide-react";
import { categoriesFor, PAYMENT_METHODS, type EntryCategory, type EntryKind, type PaymentMethod } from "../../../../src/business.js";
import { parseCedis } from "../../../../src/money.js";
import { todayInGhana, type BusinessBackend } from "../../business/store";
import type { Strings } from "../../i18n";
import { ICON } from "../icon";

import type { EntryPrefill } from "../../business/commands";

type Props = { store: BusinessBackend; t: Strings; kind: EntryKind; onClose: () => void; prefill?: EntryPrefill | null };

const chip = (on: boolean) =>
  `min-h-10 rounded-xl px-3 text-sm font-medium ${on ? "bg-brand text-white dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]" : "border border-line bg-canvas"}`;

/** Record a sale or an expense. Only a record: no money moves. */
export function EntrySheet({ store, t, kind, onClose, prefill = null }: Props) {
  const g = t.business;
  const s = g.sheet;
  const { error } = useSyncExternalStore(store.subscribe, store.getState);
  const today = todayInGhana();
  const [amountText, setAmountText] = useState(prefill?.amount ? (prefill.amount / 100).toFixed(2) : "");
  const [category, setCategory] = useState<EntryCategory | null>(prefill?.category ?? null);
  const [method, setMethod] = useState<PaymentMethod>(prefill?.method ?? "cash");
  const [date, setDate] = useState(today);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const parsed = parseCedis(amountText);
  const amount = parsed.ok && parsed.pesewas > 0 ? parsed.pesewas : null;
  const close = () => (store.clearError(), onClose());
  const title = kind === "sale" ? s.saleTitle : s.expenseTitle;

  const submit = async () => {
    if (amount === null || category === null || busy) return;
    setBusy(true);
    const ok = await store.record({ kind, amount, category, method, note: note.trim() || null, occurredOn: date });
    setBusy(false);
    if (ok) close();
  };
  const field = "mt-1 min-h-11 w-full rounded-xl border border-line bg-canvas px-3 text-ink";

  return (
    <div className="absolute inset-0 z-30 flex items-end bg-black/40" role="dialog" aria-modal="true" aria-labelledby="entry-sheet-title">
      <div className="max-h-[92%] w-full overflow-y-auto rounded-t-3xl bg-surface px-5 pt-4 pb-6">
        <div className="flex items-center justify-between">
          <h2 id="entry-sheet-title" className="text-lg font-semibold">
            {title}
          </h2>
          <button type="button" onClick={close} aria-label={s.close} className="grid size-10 place-items-center rounded-full text-muted hover:text-ink">
            <X {...ICON} size={20} />
          </button>
        </div>

        <label className="mt-2 block text-sm font-medium">
          {s.amount}
          <input
            className={`${field} money`}
            inputMode="decimal"
            autoFocus
            value={amountText}
            onChange={(e) => setAmountText(e.target.value)}
            aria-invalid={amountText !== "" && amount === null}
          />
        </label>
        {amountText !== "" && amount === null && <p className="mt-1 text-sm text-error">{s.badAmount}</p>}

        <fieldset className="mt-3">
          <legend className="text-sm font-medium">{s.category}</legend>
          <div className="mt-1 flex flex-wrap gap-2">
            {categoriesFor(kind).map((c) => (
              <button key={c} type="button" aria-pressed={category === c} onClick={() => setCategory(c)} className={chip(category === c)}>
                {g.categories[c]}
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset className="mt-3">
          <legend className="text-sm font-medium">{s.method}</legend>
          <div className="mt-1 flex gap-2">
            {PAYMENT_METHODS.map((m) => (
              <button key={m} type="button" aria-pressed={method === m} onClick={() => setMethod(m)} className={`${chip(method === m)} flex-1`}>
                {g.methods[m]}
              </button>
            ))}
          </div>
        </fieldset>

        <label className="mt-3 block text-sm font-medium">
          {s.date}
          <input type="date" className={field} value={date} max={today} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label className="mt-3 block text-sm font-medium">
          {s.note}
          <input className={field} maxLength={120} value={note} onChange={(e) => setNote(e.target.value)} placeholder={kind === "sale" ? s.notePlaceholder : ""} />
        </label>

        {prefill && <p className="mt-3 rounded-xl bg-canvas px-3 py-2 text-xs text-muted">{s.fromCommand}</p>}
        <p className="mt-3 text-xs text-muted">{s.recordOnly}</p>
        {error && (
          <p role="alert" className="mt-3 rounded-xl border border-error/30 bg-error/5 p-3 text-sm text-error">
            {error}
          </p>
        )}
        <button
          type="button"
          disabled={amount === null || category === null || date === "" || busy}
          onClick={() => void submit()}
          className="mt-4 min-h-12 w-full rounded-xl bg-brand px-4 font-medium text-white disabled:opacity-50 dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]"
        >
          {s.save}
        </button>
      </div>
    </div>
  );
}
