/**
 * "This month" on the Money tab (PRD §5J): what went out through the person's own menus and the
 * app, and the biggest categories, from recorded activity only. Nothing is shown when there's
 * nothing recorded; no balance is ever made up.
 */
import { useEffect, useState } from "react";
import { ChartBar, ChevronRight } from "lucide-react";
import { formatCedis, pesewas } from "../../../../src/money.js";
import { ApiClient } from "../../api/client.js";
import type { Strings } from "../../i18n";
import { ICON } from "../icon";

type Summary = { totals: { money_out_minor: number; count_out: number }; spending: Array<{ category: string; amount_minor: number }> };

export function SpendCard({ t, hidden, onOpen, refreshKey }: { t: Strings; hidden: boolean; onOpen: () => void; refreshKey?: unknown }) {
  const [summary, setSummary] = useState<Summary | null>(null);
  useEffect(() => {
    let live = true;
    void new ApiClient()
      .call<Summary>("GET", "/insights/summary?period=month")
      .then((r) => live && r.ok && setSummary(r.body))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [refreshKey]);
  if (!summary || summary.totals.count_out === 0) return null;
  const labels = t.insights.categories as Record<string, string>;
  const money = (n: number) => (hidden ? "GH₵ ••••" : formatCedis(pesewas(n)));
  const top = summary.spending.slice(0, 3);
  return (
    <button type="button" onClick={onOpen} data-testid="spend-card" className="glass mx-5 mt-4 block w-[calc(100%-2.5rem)] rounded-2xl p-4 text-left">
      <span className="flex items-center gap-2">
        <ChartBar {...ICON} size={20} className="text-accent" />
        <span className="flex-1 text-base font-semibold">{t.spendCard.title}</span>
        <ChevronRight {...ICON} size={18} className="text-muted" />
      </span>
      <span className="mt-2 block text-2xl font-semibold money">{money(summary.totals.money_out_minor)}</span>
      <span className="block text-xs text-muted">{t.spendCard.count(summary.totals.count_out)}</span>
      {top.length > 0 && (
        <span className="mt-3 block space-y-1 text-sm">
          {top.map((c) => (
            <span key={c.category} className="flex justify-between gap-3">
              <span className="text-muted">{labels[c.category] ?? c.category}</span>
              <span className="money">{money(c.amount_minor)}</span>
            </span>
          ))}
        </span>
      )}
    </button>
  );
}
