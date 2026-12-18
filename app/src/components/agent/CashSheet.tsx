import { useState, useSyncExternalStore } from "react";
import { X } from "lucide-react";
import { AGENT_NETWORKS, availableCash, availableFloat, expectedCommission, NETWORK_NAMES, type AgentNetwork, type AgentTransactionKind } from "../../../../src/agent.js";
import { add, formatCedis, parseCedis, subtract } from "../../../../src/money.js";
import type { CashPrefill } from "../../agent/commands";
import type { AgentBackend } from "../../agent/store";
import type { Strings } from "../../i18n";
import { ICON } from "../icon";

type Props = {
  store: AgentBackend;
  t: Strings;
  kind: AgentTransactionKind;
  network: AgentNetwork;
  /** From a spoken or typed command: what was said, for the agent to check. */
  prefill?: CashPrefill | null;
  onClose: () => void;
};

/** Start a cash-in or cash-out. It stays pending until the network confirms. */
export function CashSheet({ store, t, kind, network: initial, prefill = null, onClose }: Props) {
  const g = t.agent;
  const s = g.sheet;
  const { ledger, error } = useSyncExternalStore(store.subscribe, store.getState);
  const [network, setNetwork] = useState<AgentNetwork>(initial);
  const [phone, setPhone] = useState(prefill?.phone ?? "");
  const [amountText, setAmountText] = useState(prefill?.amount != null ? (prefill.amount / 100).toFixed(2) : "");
  const parsed = parseCedis(amountText);
  const amount = parsed.ok ? parsed.pesewas : null;
  const name = NETWORK_NAMES[network];

  const floatNow = availableFloat(ledger, network);
  const cashNow = availableCash(ledger);
  const close = () => (store.clearError(), onClose());
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (amount === null || busy) return;
    setBusy(true);
    const ok = await store.start(kind, network, phone, amount);
    setBusy(false);
    if (ok) close();
  };
  const field = "mt-1 min-h-11 w-full rounded-xl border border-line bg-canvas px-3 text-ink";

  return (
    <div className="absolute inset-0 z-30 flex items-end bg-black/40" role="dialog" aria-modal="true" aria-labelledby="cash-sheet-title">
      <div className="max-h-[92%] w-full overflow-y-auto rounded-t-3xl bg-surface px-5 pt-4 pb-6">
        <div className="flex items-center justify-between">
          <h2 id="cash-sheet-title" className="text-lg font-semibold">
            {kind === "cash_in" ? g.cashIn : g.cashOut}
          </h2>
          <button type="button" onClick={close} aria-label={s.cancel} className="grid size-10 place-items-center rounded-full text-muted hover:text-ink">
            <X {...ICON} size={20} />
          </button>
        </div>

        <fieldset className="mt-2">
          <legend className="text-sm font-medium">{s.network}</legend>
          <div className="mt-1 flex gap-2">
            {AGENT_NETWORKS.map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={network === n}
                onClick={() => setNetwork(n)}
                className={`min-h-10 flex-1 rounded-xl text-sm font-medium ${network === n ? "bg-brand text-white dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]" : "border border-line bg-canvas"}`}
              >
                {NETWORK_NAMES[n]}
              </button>
            ))}
          </div>
          {prefill?.networkGuessed && network === prefill.network && <p className="mt-1 text-xs text-warning">{s.networkGuessed}</p>}
        </fieldset>
        {prefill && <p className="mt-2 rounded-xl bg-canvas px-3 py-2 text-xs text-muted">{s.fromCommand}</p>}

        <label className="mt-3 block text-sm font-medium">
          {s.customer}
          <input className={`${field} money`} inputMode="tel" autoComplete="off" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="055 880 0487" />
        </label>
        <label className="mt-3 block text-sm font-medium">
          {s.amount}
          <input className={`${field} money`} inputMode="decimal" value={amountText} onChange={(e) => setAmountText(e.target.value)} aria-invalid={amountText !== "" && !parsed.ok} />
        </label>
        {amountText !== "" && !parsed.ok && <p className="mt-1 text-sm text-error">{s.invalidAmount}</p>}

        {amount !== null && (
          <div className="money mt-4 space-y-1 rounded-2xl bg-canvas p-4 text-sm">
            <p>
              {g.commission}: <strong>{formatCedis(expectedCommission(ledger, network, amount))}</strong>
            </p>
            <p>{s.floatAfter(name, formatCedis(floatNow), formatCedis(kind === "cash_in" ? subtract(floatNow, amount) : add(floatNow, amount)))}</p>
            <p>{s.cashAfter(formatCedis(cashNow), formatCedis(kind === "cash_in" ? add(cashNow, amount) : subtract(cashNow, amount)))}</p>
            <p className="text-muted">{s.afterNote}</p>
          </div>
        )}

        <p className="mt-3 text-xs text-muted">{kind === "cash_in" ? s.cashInNote(name) : s.cashOutNote}</p>
        {error && (
          <p role="alert" className="mt-3 rounded-xl border border-error/30 bg-error/5 p-3 text-sm text-error">
            {error}
          </p>
        )}
        <button
          type="button"
          disabled={amount === null || phone.trim() === "" || busy}
          onClick={() => void submit()}
          className="mt-4 min-h-12 w-full rounded-xl bg-brand px-4 font-medium text-white disabled:opacity-50 dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]"
        >
          {s.submit}
        </button>
      </div>
    </div>
  );
}
