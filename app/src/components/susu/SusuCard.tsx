/**
 * Susu on the Money tab: each group or collector, what was paid in (told in the chat, or read from
 * a MoMo payment to the collector) and the payout once it's the person's turn. The money is with
 * the group; the app only keeps count.
 */
import { useEffect, useState } from "react";
import { Users } from "lucide-react";
import { formatCedis, pesewas } from "../../../../src/money.js";
import type { Strings } from "../../i18n";
import type { Susu, SusuBackend } from "../../voice/susu";
import { ICON } from "../icon";

export function SusuCard({ t, backend, hidden, onAsk, refreshKey }: { t: Strings; backend: SusuBackend; hidden: boolean; onAsk: () => void; refreshKey?: unknown }) {
  const s = t.susu;
  const [items, setItems] = useState<Susu[] | null>(null);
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
  return (
    <section aria-label={s.title} data-testid="susu-card" className="glass mx-5 mt-4 rounded-2xl p-4">
      <div className="flex items-center gap-2">
        <Users {...ICON} size={20} className="text-accent" />
        <h2 className="text-base font-semibold">{s.title}</h2>
      </div>
      {items.length === 0 ? (
        <>
          <p className="mt-2 text-sm text-muted">{s.empty}</p>
          <button type="button" onClick={onAsk} className="mt-3 min-h-11 rounded-full border border-line px-4 text-sm font-medium hover:border-accent">
            {s.start}
          </button>
        </>
      ) : (
        <>
          <ul className="mt-3 space-y-3">
            {items.map((g) => (
              <li key={g.id} data-testid="susu">
                <div className="flex justify-between gap-3 text-sm">
                  <span className="font-medium">{g.name}</span>
                  <span className="money">{money(g.paid_in_minor)}</span>
                </div>
                <p className="text-xs text-muted">
                  {s.every(money(g.amount_minor), g.frequency)} · {s.times(g.contributions)}
                  {g.collector && g.collector !== g.name ? ` · ${g.collector}` : ""}
                </p>
                {g.paid_out_minor !== null && <p className="text-xs text-success">{s.received(money(g.paid_out_minor))}</p>}
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-muted">{s.note}</p>
        </>
      )}
    </section>
  );
}
