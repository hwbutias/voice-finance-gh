import { useState, useSyncExternalStore } from "react";
import { Plus, Trash2, X } from "lucide-react";
import { INVOICE_CATEGORIES, MAX_LINES, type InvoiceCategory } from "../../../../src/business-invoices.js";
import { add, formatCedis, parseCedis, ZERO, type Pesewas } from "../../../../src/money.js";
import { todayInGhana, type BusinessBackend } from "../../business/store";
import type { Strings } from "../../i18n";
import { ICON } from "../icon";

type Props = { store: BusinessBackend; t: Strings; onClose: () => void; onCreated: (invoiceId: string) => void };
type Line = { description: string; quantity: string; price: string };

const chip = (on: boolean) => `min-h-10 rounded-xl px-3 text-sm font-medium ${on ? "bg-brand text-white dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]" : "border border-line bg-canvas"}`;
const plusDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Make an invoice: who, what, when it's due, and (optionally) how to pay. */
export function NewInvoiceSheet({ store, t, onClose, onCreated }: Props) {
  const g = t.business.inv;
  const { customers, error } = useSyncExternalStore(store.subscribe, store.getState);
  const today = todayInGhana();
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [adding, setAdding] = useState(customers.length === 0);
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [category, setCategory] = useState<InvoiceCategory>("goods");
  const [lines, setLines] = useState<Line[]>([{ description: "", quantity: "1", price: "" }]);
  const [issuedOn, setIssuedOn] = useState(today);
  const [dueOn, setDueOn] = useState(plusDays(today, 7));
  const [payNote, setPayNote] = useState("");
  const [busy, setBusy] = useState(false);
  const close = () => (store.clearError(), onClose());

  const parsed = lines.map((l) => {
    const price = parseCedis(l.price);
    const quantity = Number(l.quantity);
    const ok = l.description.trim() !== "" && Number.isInteger(quantity) && quantity >= 1 && quantity <= 9_999 && price.ok && price.pesewas > 0;
    return ok && price.ok ? { description: l.description, quantity, unitPrice: price.pesewas } : null;
  });
  const allValid = parsed.every((p) => p !== null);
  const total = parsed.reduce<Pesewas>((sum, p) => (p ? add(sum, (p.unitPrice * p.quantity) as Pesewas) : sum), ZERO);
  const setLine = (i: number, patch: Partial<Line>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  const addCustomer = async () => {
    setBusy(true);
    const made = await store.addCustomer(newName, newPhone.trim() || null);
    setBusy(false);
    if (made) {
      setCustomerId(made.id);
      setAdding(false);
      setNewName("");
      setNewPhone("");
    }
  };
  const create = async () => {
    if (!customerId || !allValid || busy) return;
    setBusy(true);
    const made = await store.createInvoice({
      customerId,
      category,
      lines: parsed.filter((p) => p !== null),
      issuedOn,
      dueOn,
      paymentNote: payNote.trim() || null,
    });
    setBusy(false);
    if (made) onCreated(made.id);
  };
  const field = "mt-1 min-h-11 w-full rounded-xl border border-line bg-canvas px-3 text-ink";

  return (
    <div className="absolute inset-0 z-30 flex items-end bg-black/40" role="dialog" aria-modal="true" aria-labelledby="new-invoice-title">
      <div className="max-h-[94%] w-full overflow-y-auto rounded-t-3xl bg-surface px-5 pt-4 pb-6">
        <div className="flex items-center justify-between">
          <h2 id="new-invoice-title" className="text-lg font-semibold">
            {g.newInvoice}
          </h2>
          <button type="button" onClick={close} aria-label={g.close} className="grid size-10 place-items-center rounded-full text-muted hover:text-ink">
            <X {...ICON} size={20} />
          </button>
        </div>

        <fieldset className="mt-2">
          <legend className="text-sm font-medium">{g.customer}</legend>
          <div className="mt-1 flex flex-wrap gap-2">
            {customers.map((c) => (
              <button key={c.id} type="button" aria-pressed={customerId === c.id} onClick={() => (setCustomerId(c.id), setAdding(false))} className={chip(customerId === c.id)}>
                {c.name}
              </button>
            ))}
            {!adding && (
              <button type="button" onClick={() => setAdding(true)} className={`${chip(false)} flex items-center gap-1`}>
                <Plus {...ICON} size={16} />
                {g.newCustomer}
              </button>
            )}
          </div>
          {adding && (
            <div className="mt-2 rounded-2xl bg-canvas p-3">
              <label className="block text-sm font-medium">
                {g.customerName}
                <input className={`${field} bg-surface`} maxLength={60} value={newName} onChange={(e) => setNewName(e.target.value)} />
              </label>
              <label className="mt-2 block text-sm font-medium">
                {g.customerPhone}
                <input className={`${field} money bg-surface`} inputMode="tel" maxLength={20} value={newPhone} onChange={(e) => setNewPhone(e.target.value)} placeholder="055 123 4567" />
              </label>
              <button type="button" disabled={newName.trim().length < 2 || busy} onClick={() => void addCustomer()} className="mt-2 min-h-11 w-full rounded-xl border border-line bg-surface font-medium disabled:opacity-50">
                {g.addCustomer}
              </button>
            </div>
          )}
        </fieldset>

        <fieldset className="mt-3">
          <legend className="text-sm font-medium">{g.category}</legend>
          <div className="mt-1 flex gap-2">
            {INVOICE_CATEGORIES.map((c) => (
              <button key={c} type="button" aria-pressed={category === c} onClick={() => setCategory(c)} className={`${chip(category === c)} flex-1`}>
                {g.categories[c]}
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset className="mt-3">
          <legend className="text-sm font-medium">{g.items}</legend>
          {lines.map((l, i) => (
            <div key={i} className="mt-2 rounded-2xl border border-line p-3">
              <div className="flex items-end gap-2">
                <label className="block flex-1 text-xs font-medium">
                  {g.item} {i + 1}
                  <input className={field} maxLength={80} value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} />
                </label>
                {lines.length > 1 && (
                  <button type="button" aria-label={g.removeItem(i + 1)} onClick={() => setLines(lines.filter((_, j) => j !== i))} className="grid size-11 place-items-center rounded-xl text-muted">
                    <Trash2 {...ICON} size={18} />
                  </button>
                )}
              </div>
              <div className="mt-2 flex gap-2">
                <label className="block w-20 text-xs font-medium">
                  {g.qty}
                  <input className={`${field} money`} inputMode="numeric" value={l.quantity} onChange={(e) => setLine(i, { quantity: e.target.value })} aria-label={`${g.qty} ${i + 1}`} />
                </label>
                <label className="block flex-1 text-xs font-medium">
                  {g.price}
                  <input className={`${field} money`} inputMode="decimal" value={l.price} onChange={(e) => setLine(i, { price: e.target.value })} aria-label={`${g.price} ${i + 1}`} />
                </label>
              </div>
            </div>
          ))}
          {lines.length < MAX_LINES && (
            <button type="button" onClick={() => setLines([...lines, { description: "", quantity: "1", price: "" }])} className="mt-2 flex min-h-10 items-center gap-1 text-sm font-medium underline">
              <Plus {...ICON} size={16} />
              {g.addItem}
            </button>
          )}
        </fieldset>

        <p className="money mt-3 flex justify-between rounded-2xl bg-canvas px-4 py-3 font-semibold">
          <span>{g.total}</span>
          <span>{formatCedis(total)}</span>
        </p>

        <div className="mt-3 grid grid-cols-2 gap-3">
          <label className="block text-sm font-medium">
            {g.issuedOn}
            <input type="date" className={field} value={issuedOn} max={today} onChange={(e) => setIssuedOn(e.target.value)} />
          </label>
          <label className="block text-sm font-medium">
            {g.dueOn}
            <input type="date" className={field} value={dueOn} min={issuedOn} onChange={(e) => setDueOn(e.target.value)} />
          </label>
        </div>

        <label className="mt-3 block text-sm font-medium">
          {g.payNote}
          <input className={field} maxLength={120} value={payNote} onChange={(e) => setPayNote(e.target.value)} />
        </label>
        <p className="mt-1 text-xs text-muted">{g.payNoteHint}</p>

        {error && (
          <p role="alert" className="mt-3 rounded-xl border border-error/30 bg-error/5 p-3 text-sm text-error">
            {error}
          </p>
        )}
        <button
          type="button"
          disabled={!customerId || !allValid || busy}
          onClick={() => void create()}
          className="mt-4 min-h-12 w-full rounded-xl bg-brand px-4 font-medium text-white disabled:opacity-50 dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]"
        >
          {g.create}
        </button>
      </div>
    </div>
  );
}
