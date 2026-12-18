import { useState, useSyncExternalStore } from "react";
import { ArrowLeft, X } from "lucide-react";
import { invoiceLabel, invoiceState, receiptLabel } from "../../../../src/business-invoices.js";
import { PAYMENT_METHODS, type PaymentMethod } from "../../../../src/business.js";
import { formatCedis, parseCedis, type Pesewas } from "../../../../src/money.js";
import { dayLabel, paymentRequestText, receiptText } from "../../business/messages";
import { todayInGhana, type BusinessBackend } from "../../business/store";
import type { Strings } from "../../i18n";
import { ICON } from "../icon";
import { Money } from "../Money";

type Props = { store: BusinessBackend; t: Strings; invoiceId: string; onClose: () => void };
type View = { kind: "detail" } | { kind: "pay" } | { kind: "request" } | { kind: "receipt"; entryId: string } | { kind: "cancel" };

const chip = (on: boolean) => `min-h-10 rounded-xl px-3 text-sm font-medium ${on ? "bg-brand text-white dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]" : "border border-line bg-canvas"}`;

export function InvoiceSheet({ store, t, invoiceId, onClose }: Props) {
  const g = t.business.inv;
  const state = useSyncExternalStore(store.subscribe, store.getState);
  const { profile, invoices, customers, entries, error } = state;
  const [view, setView] = useState<View>({ kind: "detail" });
  const invoice = invoices.find((i) => i.id === invoiceId);
  if (!invoice || !profile) return null;
  const customer = customers.find((c) => c.id === invoice.customerId);
  const now = new Date();
  const st = invoiceState(invoice, entries, now);
  const allPayments = entries.filter((e) => e.invoiceId === invoice.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const close = () => (store.clearError(), onClose());
  const back = () => (store.clearError(), setView({ kind: "detail" }));
  const open = st.status === "unpaid" || st.status === "part_paid";

  const title =
    view.kind === "pay" ? g.recordPayment : view.kind === "request" ? g.requestTitle : view.kind === "cancel" ? g.cancelTitle : view.kind === "receipt" ? g.receiptTitle(receiptLabel(allPayments.find((p) => p.id === view.entryId)?.receiptNumber ?? 0)) : `${invoiceLabel(invoice.number)} · ${customer?.name ?? ""}`;

  return (
    <div className="absolute inset-0 z-30 flex items-end bg-black/40" role="dialog" aria-modal="true" aria-labelledby="invoice-sheet-title">
      <div className="max-h-[94%] w-full overflow-y-auto rounded-t-3xl bg-surface px-5 pt-4 pb-6">
        <div className="flex items-center gap-2">
          {view.kind !== "detail" && (
            <button type="button" onClick={back} aria-label={invoiceLabel(invoice.number)} className="grid size-10 place-items-center rounded-full text-muted">
              <ArrowLeft {...ICON} size={20} />
            </button>
          )}
          <h2 id="invoice-sheet-title" className="min-w-0 flex-1 text-lg font-semibold">
            {title}
          </h2>
          <button type="button" onClick={close} aria-label={g.close} className="grid size-10 place-items-center rounded-full text-muted hover:text-ink">
            <X {...ICON} size={20} />
          </button>
        </div>

        {view.kind === "detail" && (
          <>
            <p className={`mt-1 text-sm ${st.overdue ? "font-medium text-error" : "text-muted"}`}>
              {g.status[st.status]}
              {st.overdue ? ` · ${g.overdue}` : ""} · {g.issued(dayLabel(invoice.issuedOn))} · {g.due(dayLabel(invoice.dueOn))}
            </p>
            {invoice.cancelReason && <p className="mt-1 text-sm font-medium text-warning">{g.cancelledBecause(invoice.cancelReason)}</p>}
            <ul aria-label={g.items} className="mt-3 divide-y divide-line rounded-2xl border border-line">
              {invoice.lines.map((l, i) => (
                <li key={i} className="flex justify-between gap-3 px-4 py-2.5 text-sm">
                  <span className="min-w-0">
                    {l.description} <span className="text-muted">× {l.quantity}</span>
                  </span>
                  <span className="money shrink-0">{formatCedis((l.unitPrice * l.quantity) as typeof l.unitPrice)}</span>
                </li>
              ))}
            </ul>
            <dl className="money mt-3 space-y-1 rounded-2xl bg-canvas p-4 text-sm">
              <div className="flex justify-between">
                <dt>{g.total}</dt>
                <dd className="font-semibold">{formatCedis(invoice.total)}</dd>
              </div>
              <div className="flex justify-between">
                <dt>{g.paid}</dt>
                <dd>{formatCedis(st.paid)}</dd>
              </div>
              {st.status !== "cancelled" && (
                <div className="flex justify-between text-base font-semibold">
                  <dt>{g.outstanding}</dt>
                  <dd className={st.overdue ? "text-error" : ""}>{formatCedis(st.outstanding)}</dd>
                </div>
              )}
            </dl>
            {invoice.paymentNote && (
              <p className="mt-3 text-sm">
                <span className="font-medium">{g.howToPay}:</span> {invoice.paymentNote}
              </p>
            )}

            {allPayments.length > 0 && (
              <>
                <h3 className="mt-4 text-sm font-semibold">{g.payments}</h3>
                <ul className="mt-1 divide-y divide-line rounded-2xl border border-line">
                  {allPayments.map((p) => (
                    <li key={p.id} className={`flex items-center gap-3 px-4 py-2.5 text-sm ${p.voidedAt ? "opacity-70" : ""}`}>
                      <span className="min-w-0 flex-1">
                        <span className={`block ${p.voidedAt ? "line-through" : ""}`}>
                          {dayLabel(p.occurredOn)} · {t.business.methods[p.method]}
                        </span>
                        {p.voidReason && <span className="block text-xs text-warning">{t.business.cancelledBecause(p.voidReason)}</span>}
                      </span>
                      <Money amount={p.amount} className={p.voidedAt ? "line-through" : "font-medium"} />
                      <button type="button" onClick={() => setView({ kind: "receipt", entryId: p.id })} className="min-h-9 text-xs font-medium underline">
                        {g.receipt} {receiptLabel(p.receiptNumber ?? 0)}
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}

            <div className="mt-4 grid gap-2">
              {open && (
                <button type="button" onClick={() => setView({ kind: "pay" })} className="min-h-12 rounded-xl bg-brand px-4 font-medium text-white dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]">
                  {g.recordPayment}
                </button>
              )}
              {open && (
                <button type="button" onClick={() => setView({ kind: "request" })} className="min-h-12 rounded-xl border border-line font-medium">
                  {g.shareRequest}
                </button>
              )}
              {st.status === "unpaid" && (
                <button type="button" onClick={() => setView({ kind: "cancel" })} className="min-h-11 text-sm font-medium text-error underline">
                  {g.cancelInvoice}
                </button>
              )}
            </div>
          </>
        )}

        {view.kind === "pay" && <PaymentForm store={store} t={t} invoiceId={invoice.id} owed={st.outstanding} issuedOn={invoice.issuedOn} onDone={(entryId) => setView({ kind: "receipt", entryId })} />}

        {view.kind === "request" && (
          <ShareText
            t={t}
            hint={g.requestHint}
            text={paymentRequestText(t, profile, invoice, customer, entries, now)}
            title={`${profile.name} · ${invoiceLabel(invoice.number)}`}
            smsTo={customer?.phoneE164 ?? null}
          />
        )}

        {view.kind === "receipt" &&
          (() => {
            const payment = allPayments.find((p) => p.id === view.entryId);
            return payment ? <ShareText t={t} text={receiptText(t, profile, payment, invoice, customer)} title={`${profile.name} · ${receiptLabel(payment.receiptNumber ?? 0)}`} smsTo={customer?.phoneE164 ?? null} /> : null;
          })()}

        {view.kind === "cancel" && <CancelInvoice store={store} t={t} invoiceId={invoice.id} onDone={back} />}

        {error && (
          <p role="alert" className="mt-3 rounded-xl border border-error/30 bg-error/5 p-3 text-sm text-error">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}

function PaymentForm({ store, t, invoiceId, owed, issuedOn, onDone }: { store: BusinessBackend; t: Strings; invoiceId: string; owed: Pesewas; issuedOn: string; onDone: (entryId: string) => void }) {
  const g = t.business.inv;
  const today = todayInGhana();
  const [amountText, setAmountText] = useState((owed / 100).toFixed(2));
  const [method, setMethod] = useState<PaymentMethod>("momo");
  const [date, setDate] = useState(today);
  const [busy, setBusy] = useState(false);
  const parsed = parseCedis(amountText);
  const amount = parsed.ok && parsed.pesewas > 0 ? parsed.pesewas : null;
  const field = "mt-1 min-h-11 w-full rounded-xl border border-line bg-canvas px-3 text-ink";
  const save = async () => {
    if (amount === null || busy) return;
    setBusy(true);
    const made = await store.recordPayment(invoiceId, { amount, method, occurredOn: date });
    setBusy(false);
    if (made) onDone(made.id);
  };
  return (
    <>
      <p className="money mt-1 text-sm text-muted">{g.amountOwed(formatCedis(owed))}</p>
      <label className="mt-3 block text-sm font-medium">
        {g.payAmount}
        <input className={`${field} money`} inputMode="decimal" value={amountText} onChange={(e) => setAmountText(e.target.value)} aria-invalid={amount === null} />
      </label>
      {amount !== null && amount > owed && <p className="mt-1 text-sm text-error">{t.business.inv.amountOwed(formatCedis(owed))}</p>}
      <fieldset className="mt-3">
        <legend className="text-sm font-medium">{g.payMethod}</legend>
        <div className="mt-1 flex gap-2">
          {PAYMENT_METHODS.map((m) => (
            <button key={m} type="button" aria-pressed={method === m} onClick={() => setMethod(m)} className={`${chip(method === m)} flex-1`}>
              {t.business.methods[m]}
            </button>
          ))}
        </div>
      </fieldset>
      <label className="mt-3 block text-sm font-medium">
        {g.payDate}
        <input type="date" className={field} value={date} min={issuedOn} max={today} onChange={(e) => setDate(e.target.value)} />
      </label>
      <p className="mt-3 text-xs text-muted">{g.paymentOnly}</p>
      <button
        type="button"
        disabled={amount === null || amount > owed || busy}
        onClick={() => void save()}
        className="mt-4 min-h-12 w-full rounded-xl bg-brand px-4 font-medium text-white disabled:opacity-50 dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]"
      >
        {g.savePayment}
      </button>
    </>
  );
}

/** The text in full, with Share (where the device offers it), Copy and SMS. The owner sends it. */
function ShareText({ t, text, title, smsTo, hint }: { t: Strings; text: string; title: string; smsTo: string | null; hint?: string }) {
  const g = t.business.inv;
  const [copied, setCopied] = useState(false);
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <>
      {hint && <p className="mt-1 text-sm text-muted">{hint}</p>}
      <pre aria-label={title} className="mt-3 rounded-2xl border border-line bg-canvas p-4 font-sans text-sm whitespace-pre-wrap">
        {text}
      </pre>
      <div className="mt-3 grid gap-2">
        {canShare && (
          <button type="button" onClick={() => void navigator.share({ title, text }).catch(() => undefined)} className="min-h-12 rounded-xl bg-brand px-4 font-medium text-white dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]">
            {g.share}
          </button>
        )}
        <button type="button" onClick={() => void copy()} className="min-h-12 rounded-xl border border-line font-medium">
          {copied ? g.copied : g.copy}
        </button>
        {smsTo && (
          <a href={`sms:${smsTo}?body=${encodeURIComponent(text)}`} className="grid min-h-12 place-items-center rounded-xl border border-line font-medium">
            {g.sms}
          </a>
        )}
      </div>
    </>
  );
}

function CancelInvoice({ store, t, invoiceId, onDone }: { store: BusinessBackend; t: Strings; invoiceId: string; onDone: () => void }) {
  const g = t.business;
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const confirm = async () => {
    setBusy(true);
    const ok = await store.cancelInvoice(invoiceId, reason);
    setBusy(false);
    if (ok) onDone();
  };
  return (
    <>
      <p className="mt-1 text-sm text-muted">{g.inv.cancelHint}</p>
      <label className="mt-3 block text-sm font-medium">
        {g.reasonLabel}
        <input className="mt-1 min-h-11 w-full rounded-xl border border-line bg-canvas px-3 text-ink" maxLength={120} value={reason} onChange={(e) => setReason(e.target.value)} />
      </label>
      <button type="button" disabled={reason.trim().length < 3 || busy} onClick={() => void confirm()} className="mt-4 min-h-12 w-full rounded-xl bg-error px-4 font-medium text-white disabled:opacity-50">
        {g.inv.cancelInvoice}
      </button>
    </>
  );
}
