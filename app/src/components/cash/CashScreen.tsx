import { useEffect, useState, useSyncExternalStore } from "react";
import { ArrowLeft, BadgeCheck, CircleCheck, CircleX, Clock, MapPin } from "lucide-react";
import { CASH_MAX, CASH_MIN, NETWORK_NAMES } from "../../../../src/cash.js";
import { formatCedis, parseCedis } from "../../../../src/money.js";
import type { CashFlow, ReportReason } from "../../cash/store";
import type { Strings } from "../../i18n";
import { ICON } from "../icon";
import { Money } from "../Money";
import { ReceiptButton } from "../ReceiptSheet";

const primary =
  "flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 font-medium text-white disabled:opacity-50 dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)] focus-visible:outline-2 focus-visible:outline-accent";
const secondary = "flex min-h-11 w-full items-center justify-center rounded-xl border border-line bg-surface px-4 font-medium hover:border-accent focus-visible:outline-2 focus-visible:outline-accent";
const field = "min-h-12 w-full rounded-xl border border-line bg-surface px-3 text-base focus-visible:outline-2 focus-visible:outline-accent";

type Props = { flow: CashFlow; t: Strings; hidden: boolean; onBack: () => void };

/** Cash-in and cash-out with an authorised agent, customer side (PRD §16, CASH-001). */
export function CashScreen({ flow, t, hidden, onBack }: Props) {
  const state = useSyncExternalStore(flow.subscribe, flow.getState);
  const c = t.cash;

  useEffect(() => {
    void flow.load();
  }, [flow]);

  const back = () => {
    if (state.step === "start") onBack();
    else if (state.step === "confirm") void flow.edit();
    else void flow.restart();
  };

  return (
    <div className="flex h-full flex-col bg-canvas">
      <header className="flex items-center gap-2 px-3 pt-3 pb-2">
        <button type="button" onClick={back} aria-label={t.accounts.back} className="grid size-12 place-items-center rounded-full hover:bg-line/60 focus-visible:outline-2 focus-visible:outline-accent">
          <ArrowLeft {...ICON} size={22} />
        </button>
        <h1 className="flex-1 text-base font-semibold">{c.title}</h1>
      </header>
      <main className="flex-1 overflow-y-auto px-5 pb-8">
        <p className="rounded-xl border border-dashed border-line p-3 text-xs text-muted">{c.demo}</p>
        {state.error && (
          <p role="alert" className="mt-3 rounded-xl border border-error/30 bg-error/5 p-3 text-sm text-error">
            {state.error}
          </p>
        )}
        {state.loaded && state.step === "start" && <Start flow={flow} t={t} />}
        {state.step === "confirm" && <Confirm flow={flow} t={t} hidden={hidden} />}
        {state.step === "approve" && <Approve flow={flow} t={t} hidden={hidden} />}
        {state.step === "done" && <Done flow={flow} t={t} hidden={hidden} onHome={onBack} />}
      </main>
    </div>
  );
}

function Start({ flow, t }: { flow: CashFlow; t: Strings }) {
  const state = useSyncExternalStore(flow.subscribe, flow.getState);
  const c = t.cash;
  const [amountText, setAmountText] = useState(state.prefillAmount !== null ? (state.prefillAmount / 100).toFixed(2) : "");
  const [amountError, setAmountError] = useState<string | null>(null);
  const account = state.accounts.find((a) => a.id === state.accountId);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!state.agent) {
      if (state.agentCode.trim() !== "") void flow.checkAgent();
      return;
    }
    const parsed = parseCedis(amountText);
    if (!parsed.ok || parsed.pesewas < CASH_MIN || parsed.pesewas > CASH_MAX) {
      setAmountError(c.amountError);
      return;
    }
    setAmountError(null);
    void flow.prepare(parsed.pesewas);
  };

  return (
    <form onSubmit={submit} className="mt-4 space-y-4" noValidate>
      <fieldset>
        <legend className="sr-only">{c.title}</legend>
        <div className="grid grid-cols-2 gap-2 rounded-xl border border-line bg-surface p-1">
          {(["cash_out", "cash_in"] as const).map((kind) => (
            <label key={kind} className="flex min-h-11 cursor-pointer items-center justify-center rounded-lg text-sm font-medium has-[:checked]:bg-brand has-[:checked]:text-white dark:has-[:checked]:bg-accent dark:has-[:checked]:text-[#171C46]">
              <input type="radio" name="cash-kind" className="sr-only" checked={state.kind === kind} onChange={() => flow.setKind(kind)} />
              {kind === "cash_out" ? c.withdraw : c.deposit}
            </label>
          ))}
        </div>
      </fieldset>

      <div>
        <label htmlFor="cash-wallet" className="mb-1.5 block text-sm font-medium">
          {c.wallet}
        </label>
        <select id="cash-wallet" value={state.accountId ?? ""} onChange={(e) => void flow.chooseAccount(e.target.value)} className={field}>
          {state.accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name} {a.masked}
              {a.available !== null ? ` · ${formatCedis(a.available)}` : ""}
            </option>
          ))}
        </select>
        {account && account.network === null && <p className="mt-1.5 text-sm text-warning">{c.bankNote}</p>}
      </div>

      <div>
        <label htmlFor="cash-amount" className="mb-1.5 block text-sm font-medium">
          {c.amount}
        </label>
        <input
          id="cash-amount"
          inputMode="decimal"
          autoComplete="off"
          value={amountText}
          onChange={(e) => {
            setAmountText(e.target.value);
            setAmountError(null);
          }}
          aria-invalid={amountError !== null}
          aria-describedby={amountError ? "cash-amount-error" : undefined}
          className={field}
        />
        {amountError && (
          <p id="cash-amount-error" className="mt-1.5 text-sm text-error">
            {amountError}
          </p>
        )}
      </div>

      <div>
        <label htmlFor="cash-agent" className="mb-1.5 block text-sm font-medium">
          {c.agentCode}
        </label>
        <div className="flex gap-2">
          <input id="cash-agent" inputMode="numeric" autoComplete="off" value={state.agentCode} onChange={(e) => flow.setAgentCode(e.target.value)} aria-describedby="cash-agent-help" className={`${field} flex-1`} />
          {!state.agent && (
            <button type="submit" disabled={state.busy || state.agentCode.trim() === ""} className="min-h-12 rounded-xl bg-brand px-4 font-medium text-white disabled:opacity-50 dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]">
              {c.check}
            </button>
          )}
        </div>
        <p id="cash-agent-help" className="mt-1.5 text-xs text-muted">
          {c.agentHelp}
        </p>
      </div>

      {state.agent ? (
        <div role="status" className="rounded-2xl border border-success/40 bg-surface p-4">
          <p className="flex items-center gap-1.5 text-sm font-medium text-success">
            <BadgeCheck {...ICON} size={18} />
            {c.authorised}
          </p>
          <p className="mt-1 font-semibold">{state.agent.name}</p>
          <p className="text-sm text-muted">
            {state.agent.area} · {c.serves(state.agent.networks.map((n) => NETWORK_NAMES[n]).join(", "))}
          </p>
        </div>
      ) : (
        account?.network && (
          <section aria-labelledby="nearby-heading">
            <h2 id="nearby-heading" className="mb-2 text-sm font-semibold">
              {c.nearby}
            </h2>
            {state.nearby.length === 0 ? (
              <p className="text-sm text-muted">{c.nearbyNone}</p>
            ) : (
              <ul className="divide-y divide-line rounded-2xl glass">
                {state.nearby.map((a) => (
                  <li key={a.code}>
                    <button type="button" onClick={() => void flow.checkAgent(a.code)} className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left focus-visible:outline-2 focus-visible:outline-accent">
                      <MapPin {...ICON} size={18} className="shrink-0 text-muted" />
                      <span className="flex-1">
                        <span className="block text-sm font-medium">{a.name}</span>
                        <span className="block text-xs text-muted">
                          {a.area} · {c.agentCode} {a.code}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )
      )}

      {state.agent && (
        <button type="submit" disabled={state.busy} className={primary}>
          {c.continue}
        </button>
      )}
    </form>
  );
}

function Rows({ flow, t, hidden }: { flow: CashFlow; t: Strings; hidden: boolean }) {
  const state = useSyncExternalStore(flow.subscribe, flow.getState);
  const c = t.cash;
  const p = state.payment!;
  const withdraw = p.kind === "cash_out";
  const row = (label: string, value: React.ReactNode, strong = false) => (
    <div className="flex items-start justify-between gap-4 py-2.5 text-sm">
      <dt className="text-muted">{label}</dt>
      <dd className={`text-right ${strong ? "font-semibold" : "font-medium"}`}>{value}</dd>
    </div>
  );
  return (
    <dl className="divide-y divide-line rounded-2xl glass px-4">
      {row(withdraw ? c.youGet : c.youGive, <Money amount={p.amount} hidden={hidden} />)}
      {row(c.fee, withdraw ? <Money amount={p.fee} hidden={hidden} /> : c.feeNone)}
      {row(withdraw ? c.debited : c.arrives, <Money amount={withdraw ? p.total : p.amount} hidden={hidden} />, true)}
      {row(c.wallet, p.network)}
      {row(c.agent, `${p.agentName} · ${p.agentCode}`)}
      {row(c.area, p.agentArea)}
      {row(c.yourReference, <span className="money">{p.customerReference}</span>)}
      {p.providerReference && row(c.providerReference, <span className="money break-all">{p.providerReference}</span>)}
    </dl>
  );
}

function Confirm({ flow, t, hidden }: { flow: CashFlow; t: Strings; hidden: boolean }) {
  const state = useSyncExternalStore(flow.subscribe, flow.getState);
  const c = t.cash;
  const withdraw = state.payment!.kind === "cash_out";
  return (
    <div className="mt-4 space-y-3">
      <h2 className="text-lg font-semibold">{c.confirmTitle(withdraw)}</h2>
      <Rows flow={flow} t={t} hidden={hidden} />
      <p className="text-xs text-muted">{c.referenceHelp}</p>
      <button type="button" disabled={state.busy} onClick={() => void flow.confirm()} className={primary}>
        {withdraw ? c.confirmWithdraw : c.confirmDeposit}
      </button>
      <button type="button" onClick={() => void flow.edit()} className={secondary}>
        {c.change}
      </button>
      <button type="button" onClick={() => void flow.cancel()} className={secondary}>
        {c.cancel}
      </button>
    </div>
  );
}

function Approve({ flow, t, hidden }: { flow: CashFlow; t: Strings; hidden: boolean }) {
  const state = useSyncExternalStore(flow.subscribe, flow.getState);
  const c = t.cash;
  const p = state.payment!;
  const [notYet, setNotYet] = useState(false);

  if (p.kind === "cash_in") {
    return (
      <div className="mt-4 space-y-3">
        <h2 className="text-lg font-semibold">{c.depositTitle}</h2>
        <p className="text-sm">{c.depositHelp(formatCedis(p.amount), p.customerReference)}</p>
        <p className="text-sm font-medium">{c.depositWait}</p>
        <Rows flow={flow} t={t} hidden={hidden} />
        <button
          type="button"
          disabled={state.busy}
          onClick={() => void flow.refresh().then((sent) => setNotYet(!sent))}
          className={primary}
        >
          {c.checkArrived}
        </button>
        {notYet && (
          <p role="status" className="text-sm text-muted">
            {c.notYet}
          </p>
        )}
        <div className="rounded-xl border border-dashed border-warning/60 p-3">
          <p className="mb-2 text-xs text-muted">{c.agentDemo}</p>
          <button type="button" onClick={() => void flow.backend.agentSendsDemo(p)} className={secondary}>
            {c.agentSends}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mt-4 space-y-3">
      <h2 className="text-lg font-semibold">{c.approveTitle}</h2>
      <p className="text-sm">{c.approveHelp}</p>
      {p.instructions && <p className="rounded-xl border border-line bg-surface p-3 text-sm">{p.instructions}</p>}
      <Rows flow={flow} t={t} hidden={hidden} />
      <button type="button" disabled={state.busy} onClick={() => void flow.submit()} className={primary}>
        {c.approved}
      </button>
      <div className="rounded-xl border border-dashed border-warning/60 p-3">
        <p className="mb-2 text-xs text-muted">{c.demoControls}</p>
        <div className="flex gap-2">
          <button type="button" onClick={() => void flow.backend.approveDemo(p)} className={secondary}>
            {c.simulateApprove}
          </button>
          <button type="button" onClick={() => void flow.backend.declineDemo(p)} className={secondary}>
            {c.simulateDecline}
          </button>
        </div>
      </div>
    </div>
  );
}

function Done({ flow, t, hidden, onHome }: { flow: CashFlow; t: Strings; hidden: boolean; onHome: () => void }) {
  const state = useSyncExternalStore(flow.subscribe, flow.getState);
  const c = t.cash;
  const p = state.payment!;
  const ok = p.status === "successful";
  const failed = p.status === "failed" || p.status === "cancelled" || p.status === "reversed";
  const withdraw = p.kind === "cash_out";
  const title = ok ? (withdraw ? c.releaseTitle : c.arrivedTitle) : failed ? c.failedTitle : withdraw ? c.holdTitle : c.depositPendingTitle;
  const help = ok ? (withdraw ? c.releaseHelp(formatCedis(p.amount)) : c.arrivedHelp(formatCedis(p.amount), p.network)) : failed ? c.failedHelp : withdraw ? c.holdHelp : c.depositPendingHelp;
  const tone = ok ? "border-success/40 text-success" : failed ? "border-error/30 text-error" : "border-warning/50 text-warning";
  const Icon = ok ? CircleCheck : failed ? CircleX : Clock;

  return (
    <div className="mt-4 space-y-3">
      <section role="status" className={`rounded-2xl border bg-surface p-5 ${tone}`}>
        <p className="flex items-center gap-2 font-semibold">
          <Icon {...ICON} size={22} />
          {title}
        </p>
        <p className="mt-1 text-sm text-ink">{help}</p>
      </section>
      <Rows flow={flow} t={t} hidden={hidden} />
      {ok && <ReceiptButton load={() => flow.receipt()} t={t} hidden={hidden} />}
      {!ok && !failed && (
        <button type="button" disabled={state.busy} onClick={() => void flow.refresh()} className={primary}>
          {c.checkAgain}
        </button>
      )}
      <Report flow={flow} t={t} />
      <button type="button" onClick={() => void flow.restart()} className={secondary}>
        {c.another}
      </button>
      <button type="button" onClick={onHome} className={secondary}>
        {c.backHome}
      </button>
    </div>
  );
}

/** CASH-05: report a failed transaction, with the references attached. */
function Report({ flow, t }: { flow: CashFlow; t: Strings }) {
  const state = useSyncExternalStore(flow.subscribe, flow.getState);
  const c = t.cash;
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ReportReason>(state.payment?.kind === "cash_in" ? "money_not_arrived" : "cash_not_given");
  const [note, setNote] = useState("");

  if (state.caseId) {
    return (
      <p role="status" className="rounded-xl border border-line bg-surface p-3 text-sm">
        {c.reported(state.caseId)}
      </p>
    );
  }
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="text-sm font-medium text-ink underline underline-offset-2">
        {c.reportTitle}
      </button>
    );
  }
  return (
    <form
      className="space-y-3 rounded-2xl glass p-4"
      onSubmit={(e) => {
        e.preventDefault();
        void flow.report(reason, note);
      }}
    >
      <h3 className="text-sm font-semibold">{c.reportTitle}</h3>
      <p className="text-xs text-muted">{c.reportHelp}</p>
      <fieldset className="space-y-1.5">
        <legend className="sr-only">{c.reportTitle}</legend>
        {(Object.keys(c.reasons) as ReportReason[]).map((r) => (
          <label key={r} className="flex min-h-10 items-center gap-2 text-sm">
            <input type="radio" name="report-reason" checked={reason === r} onChange={() => setReason(r)} />
            {c.reasons[r]}
          </label>
        ))}
      </fieldset>
      <div>
        <label htmlFor="report-note" className="mb-1.5 block text-sm font-medium">
          {c.reportNote}
        </label>
        <textarea id="report-note" maxLength={300} rows={2} value={note} onChange={(e) => setNote(e.target.value)} className={`${field} py-2`} />
      </div>
      <button type="submit" className={primary}>
        {c.send}
      </button>
    </form>
  );
}
