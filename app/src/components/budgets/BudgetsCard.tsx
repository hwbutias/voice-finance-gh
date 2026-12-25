/**
 * Monthly budgets per spending category, on the Money tab: this month's spending (the same
 * records as the spending summary: payments made here and linked MoMo messages) against each
 * budget. Set and removed in the chat. A budget only warns; it never stops a payment.
 */
import { useEffect, useState } from "react";
import { AlertTriangle, PieChart } from "lucide-react";
import { formatCedis, pesewas } from "../../../../src/money.js";
import type { Strings } from "../../i18n";
import type { Budget, BudgetsBackend } from "../../voice/budgets";
import { ICON } from "../icon";

export function BudgetsCard({ t, backend, hidden, onAsk, refreshKey }: { t: Strings; backend: BudgetsBackend; hidden: boolean; onAsk: () => void; refreshKey?: unknown }) {
  const b = t.budgets;
  const [items, setItems] = useState<Budget[] | null>(null);
  useEffect(() => {
    let live = true;
    void backend.list().then((list) => live && setItems(list));
    return () => {
      live = false;
    };
  }, [backend, refreshKey]);
  // Shown once there is something in it (the Money tab stays short); started in the chat.
  if (items === null || items.length === 0) return null;
  const money = (n: number) => (hidden ? "GH₵ ••••" : formatCedis(pesewas(n)));
  const name = (c: string) => t.insights.categories[c as keyof Strings["insights"]["categories"]] ?? c;
  return (
    <section aria-label={b.title} data-testid="budgets-card" className="glass mx-5 mt-4 rounded-2xl p-4">
      <div className="flex items-center gap-2">
        <PieChart {...ICON} size={20} className="text-accent" />
        <h2 className="text-base font-semibold">{b.title}</h2>
      </div>
      {items.length === 0 ? (
        <>
          <p className="mt-2 text-sm text-muted">{b.empty}</p>
          <button type="button" onClick={onAsk} className="mt-3 min-h-11 rounded-full border border-line px-4 text-sm font-medium hover:border-accent">
            {b.start}
          </button>
        </>
      ) : (
        <>
          <ul className="mt-3 space-y-3">
            {items.map((x) => {
              const share = x.spent_minor / x.max_minor;
              const state = share > 1 ? "over" : share >= 0.8 ? "near" : "ok";
              return (
                <li key={x.category} data-testid="budget" data-state={state}>
                  <div className="flex justify-between gap-3 text-sm">
                    <span className="font-medium">{name(x.category)}</span>
                    <span className="money">
                      {money(x.spent_minor)} <span className="text-muted">/ {money(x.max_minor)}</span>
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-line/60" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round(share * 100))} aria-label={name(x.category)}>
                    <div className={`h-full rounded-full ${state === "over" ? "bg-error" : state === "near" ? "bg-warning" : "bg-accent"}`} style={{ width: `${Math.min(100, Math.max(2, share * 100))}%` }} />
                  </div>
                  {state !== "ok" && (
                    <p className={`mt-1 flex items-center gap-1 text-xs ${state === "over" ? "text-error" : "text-warning"}`}>
                      <AlertTriangle size={12} aria-hidden="true" />
                      {state === "over" ? b.over(money(x.spent_minor - x.max_minor)) : b.near(money(x.max_minor - x.spent_minor))}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="mt-3 text-xs text-muted">{b.note}</p>
        </>
      )}
    </section>
  );
}
