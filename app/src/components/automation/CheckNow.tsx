import { useState } from "react";
import { formatCedis, parseCedis } from "../../../../src/money.js";
import type { AutomationBackend, CheckOutcome } from "../../automation/store";
import type { Strings } from "../../i18n";

type Props = {
  store: AutomationBackend;
  t: Strings;
  ruleId: string;
  sourceName: string;
  /** Opens a prepared transfer so the user can approve it (server data only). */
  onOpenPayment?: ((id: string) => void) | undefined;
};

/**
 * "Check now" for a rule on a provider that reports no balance (MTN). The user types the balance
 * their phone shows: nothing secret. A transfer it prepares still waits for their approval.
 */
export function CheckNow({ store, t, ruleId, sourceName, onOpenPayment }: Props) {
  const c = t.automation.check;
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<CheckOutcome | null>(null);
  const parsed = parseCedis(value);

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="min-h-10 rounded-lg bg-brand px-3 text-sm font-medium text-white dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]">
        {c.button}
      </button>
    );
  }

  const submit = async () => {
    if (!parsed.ok) return;
    setBusy(true);
    setOutcome(await store.checkNow(ruleId, parsed.pesewas));
    setBusy(false);
  };

  return (
    <form
      className="mt-1 w-full rounded-xl bg-canvas p-3 text-sm"
      aria-label={c.button}
      onSubmit={(ev) => {
        ev.preventDefault();
        void submit();
      }}
    >
      <label className="block font-medium">
        {c.label(sourceName)}
        <input
          inputMode="decimal"
          autoComplete="off"
          value={value}
          onChange={(ev) => (setValue(ev.target.value), setOutcome(null))}
          className="mt-1 block min-h-11 w-full rounded-xl border border-line bg-surface px-3 text-base"
        />
      </label>
      <p className="mt-1 text-xs text-muted">{c.help}</p>
      {outcome?.ok && (
        <div role="status" className="mt-2 rounded-lg bg-surface p-2">
          {outcome.transactionId ? (
            <>
              <p>{outcome.alreadyWaiting || outcome.amount === null ? c.waiting : c.prepared(formatCedis(outcome.amount))}</p>
              {onOpenPayment && (
                <button type="button" onClick={() => onOpenPayment(outcome.transactionId!)} className="mt-2 min-h-10 w-full rounded-lg bg-brand px-3 font-medium text-white dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]">
                  {c.review}
                </button>
              )}
            </>
          ) : (
            <p>{c.nothing(t.automation.reasons[(outcome.reason ?? "nothing_to_send") as keyof Strings["automation"]["reasons"]] ?? t.automation.reasons.nothing_to_send)}</p>
          )}
        </div>
      )}
      <div className="mt-2 flex gap-2">
        <button type="submit" disabled={!parsed.ok || busy} className="min-h-10 flex-1 rounded-lg bg-brand px-3 font-medium text-white disabled:opacity-50 dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]">
          {c.submit}
        </button>
        <button type="button" onClick={() => (setOpen(false), setOutcome(null), setValue(""))} className="min-h-10 rounded-lg border border-line bg-surface px-3 font-medium">
          {t.automation.cancel}
        </button>
      </div>
    </form>
  );
}
