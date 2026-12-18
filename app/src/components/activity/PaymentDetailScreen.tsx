import { useEffect, useSyncExternalStore } from "react";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { pesewas } from "../../../../src/money.js";
import { isInFlight, rowStatus, waitsForUser, type ActivityBackend } from "../../activity/store";
import { formatTime, type Strings } from "../../i18n";
import { ICON } from "../icon";
import { Money } from "../Money";
import { ReceiptButton } from "../ReceiptSheet";
import { StatusPill } from "../StatusPill";
import { ApproveTransferPanel } from "./ApproveTransferPanel";

type Props = { store: ActivityBackend; id: string; t: Strings; hidden: boolean; onBack: () => void };

const when = (iso: string) =>
  `${new Intl.DateTimeFormat("en-GH", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Accra" }).format(new Date(iso))}, ${formatTime(iso)}`;

/** One payment from the server: what was sent, to whom, and what happened (PRD §7 Activity, §36.1). */
export function PaymentDetailScreen({ store, id, t, hidden, onBack }: Props) {
  const state = useSyncExternalStore(store.subscribe, store.getState);
  const p = state.payments[id];
  const a = t.activity;
  // Opened from a notice: the payment may not be in the list yet (e.g. a rule's transfer waiting for approval).
  const known = p !== undefined;
  useEffect(() => {
    if (!known) void store.open(id);
  }, [store, id, known]);

  const row = (label: string, value: React.ReactNode) => (
    <div className="flex items-start justify-between gap-4 py-2.5">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="text-right text-sm font-medium">{value}</dd>
    </div>
  );

  return (
    <div className="flex h-full flex-col bg-canvas">
      <header className="flex items-center gap-2 px-3 pt-3 pb-2">
        <button
          type="button"
          onClick={onBack}
          aria-label={t.accounts.back}
          className="grid size-12 place-items-center rounded-full hover:bg-line/60 focus-visible:outline-2 focus-visible:outline-accent"
        >
          <ArrowLeft {...ICON} size={22} />
        </button>
        <h1 className="flex-1 text-base font-semibold">{a.detailTitle}</h1>
      </header>
      <main className="flex-1 overflow-y-auto px-5 pb-8">
        {!p ? (
          <p className="mt-6 text-center text-sm text-muted">{a.notFound}</p>
        ) : (
          <>
            <section className="rounded-2xl glass p-5 text-center">
              <p className="text-sm text-muted">{p.bill?.biller_name ?? p.recipient.name ?? p.recipient.phone_masked}</p>
              <p className="mt-1 text-3xl font-semibold">
                <Money amount={pesewas(p.amount_minor)} hidden={hidden} />
              </p>
              <div className="mt-2 flex justify-center">
                <StatusPill status={rowStatus(p.status)} t={t} />
              </div>
              <p className="mt-1 text-sm">{t.voice.states[p.status]}</p>
            </section>

            {waitsForUser(p) && <ApproveTransferPanel store={store} payment={p} t={t} />}
            {p.status === "unknown" && <p className="mt-3 rounded-xl border border-warning/40 bg-warning/[0.06] p-3 text-sm">{a.unknownHelp}</p>}
            {(p.status === "pending" || p.status === "submitted" || p.status === "processing") && (
              <p className="mt-3 rounded-xl border border-line bg-surface p-3 text-sm">{a.stillWaiting}</p>
            )}
            {state.error && (
              <p role="alert" className="mt-3 rounded-xl border border-error/30 bg-error/5 p-3 text-sm text-error">
                {state.error}
              </p>
            )}

            {isInFlight(p.status) && (
              <button
                type="button"
                disabled={state.checking}
                onClick={() => void store.checkStatus(p.id)}
                className="mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 font-medium text-white disabled:opacity-50 dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]"
              >
                <RefreshCw {...ICON} size={18} />
                {a.checkStatus}
              </button>
            )}

            {p.status === "successful" && (
              <div className="mt-3 space-y-2">
                <ReceiptButton load={() => store.receipt(p.id)} t={t} hidden={hidden} />
              </div>
            )}

            <dl className="mt-4 divide-y divide-line rounded-2xl glass px-4">
              {row(a.amount, <Money amount={pesewas(p.amount_minor)} hidden={hidden} />)}
              {p.fee_minor !== null && row(a.fee, <Money amount={pesewas(p.fee_minor)} hidden={hidden} />)}
              {p.total_minor !== null && row(a.total, <Money amount={pesewas(p.total_minor)} hidden={hidden} />)}
              {p.cash && (
                <>
                  {row(t.cash.agent, `${p.cash.agent_name} · ${p.cash.agent_code}`)}
                  {row(t.cash.area, p.cash.agent_area)}
                  {row(t.cash.yourReference, <span className="money">{p.cash.customer_reference}</span>)}
                </>
              )}
              {p.cash ? null : p.bill ? (
                <>
                  {row(t.bills.biller, p.bill.biller_name)}
                  {p.bill.reference_masked && row(t.bills.reference, p.bill.reference_masked)}
                  {p.bill.customer_name && row(t.bills.customer, p.bill.customer_name)}
                  {p.bill.bundle && row(t.bills.bundleRow, p.bill.bundle.label)}
                  {p.bill.token && row(t.bills.token, <span className="money">{p.bill.token.value} (DEMO)</span>)}
                </>
              ) : (
                <>
                  {row(a.to, p.recipient.name ?? "—")}
                  {p.bank ? (
                    <>
                      {p.bank.bank_name && row(a.bank, p.bank.bank_name)}
                      {row(a.accountNumber, p.bank.account_masked)}
                    </>
                  ) : (
                    p.recipient.network && row(a.network, p.recipient.network)
                  )}
                </>
              )}
              {p.recipient.phone_masked && row(a.number, p.recipient.phone_masked)}
              {p.source && row(a.from, `${p.source.name} · ${p.source.masked}`)}
              {p.automatic && row(a.rule, p.automatic.rule_name)}
              {p.provider_reference && row(a.reference, <span className="break-all">{p.provider_reference}</span>)}
              {row(a.started, when(p.created_at))}
              {p.receipt && row(t.receipt.number, <span className="money">{p.receipt.number}</span>)}
            </dl>

            <h2 className="mt-5 text-sm font-semibold">{a.timeline}</h2>
            <ol className="mt-2 border-l-2 border-line pl-4">
              {p.history.map((h, i) => (
                <li key={i} className="relative pb-3">
                  <span className="absolute top-1.5 -left-[21px] size-2 rounded-full bg-muted" aria-hidden="true" />
                  <p className="text-sm">{t.voice.states[h.to]}</p>
                  <p className="text-xs text-muted">{when(h.at)}</p>
                </li>
              ))}
            </ol>
          </>
        )}
      </main>
    </div>
  );
}
