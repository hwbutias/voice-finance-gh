/**
 * Who owes who, on the Money tab: money lent and borrowed, from what the person said in the chat
 * and the networks' own MoMo messages (a payment back is marked from the message). Added and
 * cleared in the chat; no money moves and nobody is contacted.
 */
import { useEffect, useState } from "react";
import { HandCoins } from "lucide-react";
import { formatCedis, pesewas } from "../../../../src/money.js";
import type { Strings } from "../../i18n";
import type { Debt, DebtsBackend } from "../../voice/debts";
import { ICON } from "../icon";

export function DebtsCard({ t, backend, hidden, onAsk, refreshKey }: { t: Strings; backend: DebtsBackend; hidden: boolean; onAsk: () => void; refreshKey?: unknown }) {
  const d = t.debts;
  const [open, setOpen] = useState<Debt[] | null>(null);
  useEffect(() => {
    let live = true;
    void backend.list().then((list) => live && setOpen(list ? list.open : null));
    return () => {
      live = false;
    };
  }, [backend, refreshKey]);
  // Shown once there is something in it (the Money tab stays short); started in the chat.
  if (open === null || open.length === 0) return null;
  const money = (n: number) => (hidden ? "GH₵ ••••" : formatCedis(pesewas(n)));
  const group = (title: string, items: Debt[], testid: string) =>
    items.length > 0 && (
      <div className="mt-3" data-testid={testid}>
        <p className="text-xs font-semibold uppercase tracking-[0.08em] text-muted">{title}</p>
        <ul className="mt-1.5 space-y-2">
          {items.map((debt) => (
            <li key={debt.id} data-testid="debt">
              <div className="flex justify-between gap-3 text-sm">
                <span className="font-medium">{debt.name}</span>
                <span className="money">{money(debt.amount_minor - debt.paid_minor)}</span>
              </div>
              {debt.paid_minor > 0 && <p className="text-xs text-muted">{d.paid(money(debt.paid_minor), money(debt.amount_minor))}</p>}
            </li>
          ))}
        </ul>
      </div>
    );
  return (
    <section aria-label={d.title} data-testid="debts-card" className="glass mx-5 mt-4 rounded-2xl p-4">
      <div className="flex items-center gap-2">
        <HandCoins {...ICON} size={20} className="text-accent" />
        <h2 className="text-base font-semibold">{d.title}</h2>
      </div>
      {open.length === 0 ? (
        <>
          <p className="mt-2 text-sm text-muted">{d.empty}</p>
          <button type="button" onClick={onAsk} className="mt-3 min-h-11 rounded-full border border-line px-4 text-sm font-medium hover:border-accent">
            {d.start}
          </button>
        </>
      ) : (
        <>
          {group(d.owedToMe, open.filter((x) => x.direction === "owed_to_me"), "debts-owed-to-me")}
          {group(d.iOwe, open.filter((x) => x.direction === "i_owe"), "debts-i-owe")}
          <p className="mt-3 text-xs text-muted">{d.note}</p>
        </>
      )}
    </section>
  );
}
