/**
 * Savings goals on the Money tab: each goal's progress, from what the person said they put aside.
 * The money stays where they keep it; the card says so. Goals are set and updated in the chat.
 */
import { useEffect, useState } from "react";
import { PiggyBank } from "lucide-react";
import { formatCedis, pesewas } from "../../../../src/money.js";
import type { Strings } from "../../i18n";
import type { SavingsGoal, SavingsGoalsBackend } from "../../voice/savings";
import { ICON } from "../icon";

export function GoalsCard({ t, backend, hidden, onAsk, refreshKey }: { t: Strings; backend: SavingsGoalsBackend; hidden: boolean; onAsk: () => void; refreshKey?: unknown }) {
  const g = t.goals;
  const [goals, setGoals] = useState<SavingsGoal[] | null>(null);
  useEffect(() => {
    let live = true;
    void backend.list().then((list) => live && setGoals(list));
    return () => {
      live = false;
    };
  }, [backend, refreshKey]);
  // Shown once there is something in it (the Money tab stays short); started in the chat.
  if (goals === null || goals.length === 0) return null;
  const money = (n: number) => (hidden ? "GH₵ ••••" : formatCedis(pesewas(n)));
  return (
    <section aria-label={g.title} data-testid="goals-card" className="glass mx-5 mt-4 rounded-2xl p-4">
      <div className="flex items-center gap-2">
        <PiggyBank {...ICON} size={20} className="text-accent" />
        <h2 className="text-base font-semibold">{g.title}</h2>
      </div>
      {goals.length === 0 ? (
        <>
          <p className="mt-2 text-sm text-muted">{g.empty}</p>
          <button type="button" onClick={onAsk} className="mt-3 min-h-11 rounded-full border border-line px-4 text-sm font-medium hover:border-accent">
            {g.start}
          </button>
        </>
      ) : (
        <ul className="mt-3 space-y-3">
          {goals.map((goal) => {
            const pct = Math.min(100, Math.round((goal.saved_minor / goal.target_minor) * 100));
            return (
              <li key={goal.id} data-testid="goal">
                <div className="flex justify-between gap-3 text-sm">
                  <span className="font-medium">{goal.name}</span>
                  <span className="money text-muted">
                    {money(goal.saved_minor)} / {money(goal.target_minor)}
                  </span>
                </div>
                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={goal.name}>
                  <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
                </div>
                {goal.due_on && <p className="mt-1 text-xs text-muted">{g.by(new Date(`${goal.due_on}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }))}</p>}
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-3 text-xs text-muted">{g.note}</p>
    </section>
  );
}
