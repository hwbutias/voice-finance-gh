import { useState, useSyncExternalStore } from "react";
import { X } from "lucide-react";
import { NETWORK_NAMES, type Reconciliation } from "../../../../src/agent.js";
import { formatCedis, parseCedis, type Pesewas } from "../../../../src/money.js";
import type { AgentBackend } from "../../agent/store";
import type { Strings } from "../../i18n";
import { ICON } from "../icon";

type Props = { store: AgentBackend; t: Strings; onClose: () => void };

const signed = (p: Pesewas) => (p > 0 ? `+${formatCedis(p)}` : formatCedis(p));
const STATUS_STYLE = { balanced: "text-success", variance: "text-error", incomplete: "text-warning" } as const;

/** Agent counts the cash; we compare cash and every network's float with the records. */
export function ReconcileSheet({ store, t, onClose }: Props) {
  const g = t.agent;
  const r = g.rec;
  const [counted, setCounted] = useState("");
  const [result, setResult] = useState<Reconciliation | null>(null);
  const parsed = parseCedis(counted);
  const { error } = useSyncExternalStore(store.subscribe, store.getState);

  return (
    <div className="absolute inset-0 z-30 flex items-end bg-black/40" role="dialog" aria-modal="true" aria-labelledby="rec-title">
      <div className="max-h-[92%] w-full overflow-y-auto rounded-t-3xl bg-surface px-5 pt-4 pb-6">
        <div className="flex items-center justify-between">
          <h2 id="rec-title" className="text-lg font-semibold">
            {r.title}
          </h2>
          <button type="button" onClick={onClose} aria-label={r.close} className="grid size-10 place-items-center rounded-full text-muted hover:text-ink">
            <X {...ICON} size={20} />
          </button>
        </div>
        <p className="mt-1 text-sm text-muted">{r.intro}</p>
        <label className="mt-3 block text-sm font-medium">
          {r.counted}
          <input
            className="money mt-1 min-h-11 w-full rounded-xl border border-line bg-canvas px-3 text-ink"
            inputMode="decimal"
            value={counted}
            onChange={(e) => setCounted(e.target.value)}
          />
        </label>
        <button
          type="button"
          disabled={!parsed.ok}
          onClick={() => void (parsed.ok && store.runReconciliation(parsed.pesewas).then(setResult))}
          className="mt-3 min-h-12 w-full rounded-xl bg-brand px-4 font-medium text-white disabled:opacity-50 dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]"
        >
          {r.run}
        </button>

        {error && !result && (
          <p role="alert" className="mt-3 rounded-xl border border-error/30 bg-error/5 p-3 text-sm text-error">
            {error}
          </p>
        )}

        {result && (
          <section aria-live="polite" className="mt-4">
            <p className={`text-lg font-semibold ${STATUS_STYLE[result.status]}`}>{g.recStatus[result.status]}</p>
            <ul className="mt-2 divide-y divide-line text-sm">
              {[
                ...result.networks.map((n) => ({
                  key: n.network,
                  name: NETWORK_NAMES[n.network],
                  expected: n.expected,
                  otherLabel: r.reported,
                  other: n.reported === null ? r.unreachable : formatCedis(n.reported),
                  variance: n.variance,
                })),
                { key: "cash", name: g.cash, expected: result.cash.expected, otherLabel: r.counted2, other: formatCedis(result.cash.counted), variance: result.cash.variance },
              ].map((row) => (
                <li key={row.key} className="py-2.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-medium">{row.name}</span>
                    <span className={`money font-semibold ${row.variance ? "text-error" : ""}`}>
                      {row.variance === null ? "–" : row.variance === 0 ? "✓ " + formatCedis(row.variance) : signed(row.variance)}
                    </span>
                  </div>
                  <p className="money mt-0.5 text-xs text-muted">
                    {r.expected} {formatCedis(row.expected)} · {row.otherLabel} {row.other}
                  </p>
                </li>
              ))}
            </ul>
            {result.pendingTransactionIds.length > 0 && <p className="mt-2 text-sm text-warning">{r.pending(result.pendingTransactionIds.length)}</p>}
            <button type="button" onClick={onClose} className="mt-4 min-h-12 w-full rounded-xl border border-line px-4 font-medium">
              {r.close}
            </button>
          </section>
        )}
      </div>
    </div>
  );
}
