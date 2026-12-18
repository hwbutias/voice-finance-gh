import { useState, useSyncExternalStore } from "react";
import { MessageSquare } from "lucide-react";
import type { BalanceCapRule } from "../../../../src/automation.js";
import type { AutomationBackend } from "../../automation/store";
import type { Strings } from "../../i18n";
import type { RuleControl } from "../../voice/session";
import { ICON } from "../icon";

type Props = {
  store: AutomationBackend;
  t: Strings;
  control: RuleControl;
  /** "change": open the editor for this rule with the changes filled in. */
  onChange: (rule: BalanceCapRule) => void;
  onDone: () => void;
};

/** The rules a spoken request could mean: the account named appears in them (either side). */
export function rulesFor(rules: readonly BalanceCapRule[], control: RuleControl): BalanceCapRule[] {
  const uses = (r: BalanceCapRule) => control.accountId === null || r.sourceAccountId === control.accountId || r.destinationAccountId === control.accountId;
  switch (control.action) {
    case "pause":
    case "stop_all":
      return rules.filter((r) => r.status === "active" && (control.action === "stop_all" || uses(r)));
    case "resume":
      return rules.filter((r) => r.status === "paused" && uses(r));
    case "change":
      return rules.filter(uses);
  }
}

/**
 * What the assistant was asked about an existing rule (PRD §18: pause, resume, modify). Nothing
 * changes from the words alone: the user taps to confirm here, on the rule they mean.
 */
export function RuleControlCard({ store, t, control, onChange, onDone }: Props) {
  const state = useSyncExternalStore(store.subscribe, store.getState);
  const c = t.automation.control;
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const candidates = rulesFor(state.automation.rules, control);
  const account = control.accountId ? store.accountName(control.accountId) : null;

  const act = async (rule: BalanceCapRule | null) => {
    if (control.action === "change") return rule && onChange(rule);
    setBusy(true);
    if (control.action === "stop_all") await store.emergencyPause();
    else if (rule && control.action === "pause") await store.pause(rule.id);
    else if (rule && control.action === "resume") await store.resume(rule.id);
    setBusy(false);
    if (store.getState().error) return;
    setDone(control.action === "pause" || control.action === "resume" ? c.done[control.action](rule?.name ?? "") : c.done.stop_all());
  };
  const label = control.action === "stop_all" ? c.stopAll : c[control.action];
  const primary = "min-h-11 flex-1 rounded-xl bg-brand px-3 text-sm font-medium text-white disabled:opacity-50 dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]";
  const secondary = "min-h-11 flex-1 rounded-xl border border-line bg-surface px-3 text-sm font-medium";

  return (
    <section aria-label={c.title} className="mt-4 rounded-2xl border-2 border-accent bg-surface p-4">
      <p className="flex items-center gap-2 text-xs font-medium text-muted">
        <MessageSquare {...ICON} size={14} aria-hidden />
        {c.title}
      </p>
      {done ? (
        <>
          <p role="status" className="mt-2 font-medium">{done}</p>
          <button type="button" onClick={onDone} className={`${secondary} mt-3 w-full`}>{c.back}</button>
        </>
      ) : candidates.length === 0 ? (
        <>
          <p className="mt-2">{control.action === "stop_all" ? c.none.stop_all() : c.none[control.action](account)}</p>
          <button type="button" onClick={onDone} className={`${secondary} mt-3 w-full`}>{c.back}</button>
        </>
      ) : control.action === "stop_all" ? (
        <>
          <p className="mt-2 font-medium">{c.stopAllAsk}</p>
          <div className="mt-3 flex gap-2">
            <button type="button" disabled={busy} onClick={() => void act(null)} className={primary}>{label}</button>
            <button type="button" onClick={onDone} className={secondary}>{c.notNow}</button>
          </div>
        </>
      ) : (
        <>
          <p className="mt-2 font-medium">{candidates.length === 1 ? c.askOne[control.action] : c.ask[control.action]}</p>
          <ul className="mt-2 space-y-2">
            {candidates.map((rule) => (
              <li key={rule.id} className="flex items-center gap-2 rounded-xl bg-canvas p-2">
                <span className="flex-1 text-sm">
                  <span className="block font-medium">{rule.name}</span>
                  <span className="text-xs text-muted">
                    {store.accountName(rule.sourceAccountId)} → {store.accountName(rule.destinationAccountId)}
                  </span>
                </span>
                <button type="button" disabled={busy} onClick={() => void act(rule)} className="min-h-10 rounded-lg bg-brand px-3 text-sm font-medium text-white disabled:opacity-50 dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]">
                  {label}
                </button>
              </li>
            ))}
          </ul>
          <button type="button" onClick={onDone} className={`${secondary} mt-3 w-full`}>{c.notNow}</button>
        </>
      )}
    </section>
  );
}
