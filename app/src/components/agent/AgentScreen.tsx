import { useState, useSyncExternalStore } from "react";
import { ArrowDownLeft, ArrowUpRight, Headphones, Scale, TriangleAlert } from "lucide-react";
import { AGENT_NETWORKS, lowFloatAlerts, NETWORK_NAMES, summarize, type AgentTransaction, type AgentTransactionKind, type NetworkFilter } from "../../../../src/agent.js";
import { formatCedis } from "../../../../src/money.js";
import { formatPhone, maskPhone, normalizeGhanaPhone } from "../../../../src/phone.js";
import type { AgentBackend } from "../../agent/store";
import { formatTime, type Language, type Strings } from "../../i18n";
import type { SpeechInput } from "../../voice/speech";
import type { SpeechOutput } from "../../voice/voice-out";
import { ICON } from "../icon";
import { Money } from "../Money";
import type { CashPrefill } from "../../agent/commands";
import { AgentAsk } from "./AgentAsk";
import { CashSheet } from "./CashSheet";
import { ReconcileSheet } from "./ReconcileSheet";

type Props = {
  store: AgentBackend;
  t: Strings;
  language: Language;
  onSwitchToPersonal: () => void;
  /** The app's voice and, in Twi, the Twi microphone (Khaya); defaults: the browser's. */
  voice?: SpeechOutput;
  speech?: SpeechInput;
};

const REC_STYLE = { balanced: "text-success", variance: "text-error", incomplete: "text-warning", none: "text-muted" } as const;
const TX_STYLE = { confirmed: "bg-success/10 text-success", pending: "bg-warning/[0.06] text-warning", failed: "bg-error/10 text-error" } as const;

export function AgentScreen({ store, t, language, onSwitchToPersonal, voice, speech }: Props) {
  const { ledger, reconciliation } = useSyncExternalStore(store.subscribe, store.getState);
  const g = t.agent;
  const [filter, setFilter] = useState<NetworkFilter>("all");
  // Remembered on this device: an agent working in public keeps it on.
  const [discreet, setDiscreetState] = useState(() => localStorage.getItem("agentDiscreet") === "on");
  const setDiscreet = (on: boolean) => {
    setDiscreetState(on);
    if (on) localStorage.setItem("agentDiscreet", "on");
    else localStorage.removeItem("agentDiscreet");
  };
  const [sheet, setSheet] = useState<AgentTransactionKind | "reconcile" | null>(null);
  const [prefill, setPrefill] = useState<CashPrefill | null>(null);
  const now = new Date();
  const summary = summarize(ledger, filter, now);
  const alerts = lowFloatAlerts(ledger).filter((a) => filter === "all" || a.network === filter);
  const recStatus = reconciliation && reconciliation.at.slice(0, 10) === now.toISOString().slice(0, 10) ? reconciliation.status : "none";
  const transactions = ledger.transactions.filter((tx) => filter === "all" || tx.network === filter).slice().reverse();

  const customer = (tx: AgentTransaction) => {
    const phone = normalizeGhanaPhone(tx.customerPhoneE164);
    // From the server, numbers arrive already masked (it never sends full customer numbers to the browser).
    if (!phone.ok) return tx.customerPhoneE164.includes("•") ? tx.customerPhoneE164 : g.hiddenCustomer;
    return discreet ? maskPhone(phone.phone) : formatPhone(phone.phone);
  };

  return (
    <div className="flex h-full flex-col">
      <header className="bg-brand px-5 pt-4 pb-5 text-hero-text">
        <div className="flex items-center justify-between gap-2">
          <span className="rounded-full bg-accent px-2.5 py-1 text-xs font-semibold text-[#171C46]">{g.mode}</span>
          <button type="button" onClick={onSwitchToPersonal} className="min-h-9 rounded-full border border-white/30 px-3 text-sm font-medium">
            {g.switchToPersonal}
          </button>
        </div>
        <h1 className="mt-3 text-2xl font-semibold">{g.title}</h1>
        <label className="mt-3 flex cursor-pointer items-start gap-3 rounded-2xl bg-white/10 p-3">
          <Headphones {...ICON} size={20} className="mt-0.5 shrink-0" />
          <span className="flex-1">
            <span className="block text-sm font-medium">{g.discreet}</span>
            <span className="block text-xs text-hero-muted">{discreet ? g.discreetOn : store.mode === "api" ? g.discreetServer : g.discreetOff}</span>
          </span>
          <input type="checkbox" role="switch" checked={discreet} onChange={(e) => setDiscreet(e.target.checked)} className="peer sr-only" />
          <span aria-hidden className="relative mt-0.5 h-6 w-11 shrink-0 rounded-full bg-white/30 transition peer-checked:bg-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-white after:absolute after:top-0.5 after:left-0.5 after:size-5 after:rounded-full after:bg-white after:transition peer-checked:after:translate-x-5" />
        </label>
      </header>

      <main className="flex-1 overflow-y-auto pb-6">
        <AgentAsk
          store={store}
          t={t}
          discreet={discreet}
          language={language}
          {...(voice ? { voice } : {})}
          {...(speech ? { speech } : {})}
          onAction={(action) => {
            if (action.kind === "reconcile") return setSheet("reconcile");
            if (action.prefill.network) setFilter(action.prefill.network);
            setPrefill(action.prefill);
            setSheet(action.prefill.direction);
          }}
        />
        <div role="group" aria-label={g.networks} className="flex gap-2 overflow-x-auto px-5 pt-4">
          {(["all", ...AGENT_NETWORKS] as const).map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={filter === n}
              onClick={() => setFilter(n)}
              className={`min-h-10 shrink-0 rounded-full px-4 text-sm font-medium ${filter === n ? "bg-brand text-white dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]" : "border border-line bg-surface text-ink"}`}
            >
              {n === "all" ? g.all : NETWORK_NAMES[n]}
            </button>
          ))}
        </div>

        {alerts.map((a) => (
          <p key={a.network} role="status" className="mx-5 mt-3 flex items-center gap-2 rounded-xl border border-warning/50 bg-surface px-3 py-2 text-sm font-medium text-warning">
            <TriangleAlert {...ICON} size={16} className="shrink-0" />
            {g.lowFloat(NETWORK_NAMES[a.network], formatCedis(a.available))}
          </p>
        ))}

        <div className="mt-4 grid grid-cols-2 gap-3 px-5">
          <Kpi label={g.float} note={filter === "all" ? g.all : NETWORK_NAMES[filter]}>
            <Money amount={summary.float} />
          </Kpi>
          <Kpi label={g.cash} note={g.cashNote}>
            <Money amount={summary.cash} />
          </Kpi>
          <Kpi label={g.commissions} note={g.commissionsNote(summary.count)}>
            <Money amount={summary.commissions} />
          </Kpi>
          <button type="button" onClick={() => setSheet("reconcile")} className="rounded-2xl glass p-3 text-left">
            <span className="flex items-center gap-1.5 text-xs text-muted">
              <Scale {...ICON} size={14} />
              {g.reconciliation}
            </span>
            <span className={`mt-1 block text-base font-semibold ${REC_STYLE[recStatus]}`}>{g.recStatus[recStatus]}</span>
            <span className="mt-0.5 block text-xs font-medium underline">{g.run}</span>
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 px-5">
          {(["cash_in", "cash_out"] as const).map((kind) => (
            <button
              key={kind}
              type="button"
              onClick={() => (setPrefill(null), setSheet(kind))}
              className="flex min-h-16 items-center gap-3 rounded-2xl bg-brand px-4 text-left text-white dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]"
            >
              {kind === "cash_in" ? <ArrowDownLeft {...ICON} size={22} /> : <ArrowUpRight {...ICON} size={22} />}
              <span>
                <span className="block font-semibold">{kind === "cash_in" ? g.cashIn : g.cashOut}</span>
                <span className="block text-xs opacity-80">{kind === "cash_in" ? g.cashInHint : g.cashOutHint}</span>
              </span>
            </button>
          ))}
        </div>

        <p className="mt-3 px-5 text-sm text-muted">
          {g.today}: {g.deposits} <Money amount={summary.deposits} className="font-medium text-ink" /> · {g.withdrawals}{" "}
          <Money amount={summary.withdrawals} className="font-medium text-ink" />
        </p>

        <h2 className="mt-5 px-5 text-lg font-semibold">{g.transactions}</h2>
        {transactions.length === 0 ? (
          <p className="mt-2 px-5 text-sm text-muted">{g.noTransactions}</p>
        ) : (
          <ul className="mx-5 mt-2 divide-y divide-line rounded-2xl glass">
            {transactions.map((tx) => (
              <li key={tx.id} className="px-4 py-3">
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">
                      {g.kind[tx.kind]} · {NETWORK_NAMES[tx.network]}
                    </p>
                    <p className="money text-sm text-muted">
                      {customer(tx)} · {formatTime(tx.createdAt)}
                    </p>
                  </div>
                  <div className="text-right">
                    <Money amount={tx.amount} className="font-semibold" />
                    <span className={`mt-1 block rounded-full px-2 py-0.5 text-xs font-medium ${TX_STYLE[tx.status]}`}>{g.status[tx.status]}</span>
                  </div>
                </div>
                {tx.status === "pending" && (
                  <p className="mt-1.5 text-xs font-medium text-warning">{tx.kind === "cash_out" ? g.pendingCashOut : g.pendingCashIn}</p>
                )}
                {tx.status === "confirmed" && (
                  <p className="mt-1 text-xs text-muted">
                    {g.commission} <Money amount={tx.commission} />
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 px-5 text-xs text-muted">{g.demoRates}</p>
      </main>

      {(sheet === "cash_in" || sheet === "cash_out") && (
        <CashSheet
          store={store}
          t={t}
          kind={sheet}
          network={prefill?.network ?? (filter === "all" ? "mtn" : filter)}
          prefill={prefill}
          onClose={() => {
            setSheet(null);
            setPrefill(null);
          }}
        />
      )}
      {sheet === "reconcile" && <ReconcileSheet store={store} t={t} onClose={() => setSheet(null)} />}
    </div>
  );
}

function Kpi({ label, note, children }: { label: string; note: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl glass p-3">
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-1 text-base font-semibold">{children}</p>
      <p className="mt-0.5 text-xs text-muted">{note}</p>
    </div>
  );
}
