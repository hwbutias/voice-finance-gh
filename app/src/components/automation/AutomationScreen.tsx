import { useState, useSyncExternalStore } from "react";
import { ArrowDown, CirclePause, Pencil, Plus, ShieldCheck, Trash2, TriangleAlert } from "lucide-react";
import type { BalanceCapRule } from "../../../../src/automation.js";
import type { AutomationBackend, LogEntry } from "../../automation/store";
import { CheckNow } from "./CheckNow";
import { formatTime, type Strings } from "../../i18n";
import { ICON } from "../icon";
import { Money } from "../Money";
import { formatCedis } from "../../../../src/money.js";
import { RuleEditor } from "./RuleEditor";
import type { RuleControl, RuleHandoff } from "../../voice/session";
import { RuleControlCard } from "./RuleControlCard";

type Props = {
  store: AutomationBackend;
  t: Strings;
  /** A rule the assistant drafted: the editor opens with it, unsaved. */
  drafted?: RuleHandoff | null;
  /** Called once the drafted rule's editor closes (saved or not). */
  onDraftDone?: () => void;
  /** The assistant was asked to pause, turn back on or change a rule: the user confirms here. */
  control?: RuleControl | null;
  onControlDone?: () => void;
  /** Opens a payment (a transfer "Check now" prepared), server data only. */
  onOpenPayment?: ((id: string) => void) | undefined;
};

const STATUS_STYLE: Record<BalanceCapRule["status"], string> = {
  active: "bg-success/10 text-success",
  paused: "bg-line text-muted",
  draft: "bg-line text-muted",
  suspended: "bg-error/10 text-error",
};

export function AutomationScreen({ store, t, drafted = null, onDraftDone, control = null, onControlDone, onOpenPayment }: Props) {
  const state = useSyncExternalStore(store.subscribe, store.getState);
  const a = t.automation;
  const [editing, setEditing] = useState<BalanceCapRule | "new" | null>(drafted ? "new" : null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  // Set when the editor was opened from the assistant's "change my rule".
  const [changing, setChanging] = useState(false);
  const anyActive = state.automation.rules.some((r) => r.status === "active");
  const ruleAccounts = new Set(state.automation.rules.flatMap((r) => [r.sourceAccountId, r.destinationAccountId]));

  return (
    <div className="flex h-full flex-col">{/* not relative: the editor sheet covers the whole phone, nav included */}
      <main className="flex-1 overflow-y-auto px-5 pt-5 pb-6">
        <h1 className="text-2xl font-semibold">{a.title}</h1>
        <p className="mt-1 text-sm text-muted">{a.intro}</p>

        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={() => setEditing("new")}
            className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-brand px-4 font-medium text-white dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]"
          >
            <Plus {...ICON} size={18} />
            {a.create}
          </button>
          <button
            type="button"
            onClick={() => void store.emergencyPause()}
            disabled={!anyActive}
            className="flex min-h-11 items-center gap-2 rounded-xl border border-line bg-surface px-4 font-medium text-ink disabled:opacity-50"
          >
            <CirclePause {...ICON} size={18} />
            {a.pauseAll}
          </button>
        </div>

        {control && !editing && (
          <RuleControlCard
            store={store}
            t={t}
            control={control}
            onChange={(rule) => {
              setChanging(true);
              setEditing(rule);
            }}
            onDone={() => onControlDone?.()}
          />
        )}

        {state.error && !editing && (
          <div role="alert" className="mt-4 flex items-start gap-2 rounded-xl border border-error/30 bg-error/5 p-3 text-sm text-error">
            <TriangleAlert {...ICON} size={18} className="mt-0.5 shrink-0" />
            <p className="flex-1">{state.error}</p>
            <button type="button" onClick={() => store.clearError()} className="font-medium underline">
              OK
            </button>
          </div>
        )}

        <ul className="mt-4 space-y-3">
          {state.automation.rules.length === 0 && <li className="text-sm text-muted">{a.empty}</li>}
          {state.automation.rules.map((rule) => (
            <li key={rule.id} className="rounded-2xl glass p-4">
              <div className="flex items-center gap-3">
                <span className="grid size-10 place-items-center rounded-full bg-accent text-[#171C46]">
                  <ShieldCheck {...ICON} size={20} />
                </span>
                <p className="flex-1 font-medium">{rule.name}</p>
                <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[rule.status]}`}>{a.status[rule.status]}</span>
              </div>

              {/* The flow: [MTN MoMo > GH₵1,000] → [Auto-sweep excess] → [GCB Bank] */}
              <div className="mt-3 flex flex-col items-stretch gap-1 text-sm">
                <div className="rounded-xl bg-canvas px-3 py-2 font-medium">
                  {store.accountName(rule.sourceAccountId)} &gt; <Money amount={rule.maxBalance} />
                </div>
                <ArrowDown {...ICON} size={16} className="self-center text-muted" aria-hidden />
                <div className="rounded-xl border border-dashed border-line px-3 py-2 text-muted">{a.sweep}</div>
                <ArrowDown {...ICON} size={16} className="self-center text-muted" aria-hidden />
                <div className="rounded-xl bg-canvas px-3 py-2 font-medium">{store.accountName(rule.destinationAccountId)}</div>
              </div>

              <ul className="mt-3 space-y-0.5 text-xs text-muted">
                <li>{rule.feeHandling === "from_transfer" ? a.feeFromTransfer : a.feeFromSource}</li>
                <li>{rule.dailyLimit === null ? a.noLimit : a.dailyLimitLine(formatCedis(rule.dailyLimit))}</li>
                <li>
                  {rule.status === "suspended"
                    ? a.suspendedNote
                    : rule.mandateExpiresAt
                      ? (rule.approval === "each_time" ? a.runsUntil : a.approvedUntil)(new Date(rule.mandateExpiresAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }))
                      : a.notApproved}
                </li>
                {rule.mandateId && <li className="money break-all">{rule.mandateId}</li>}
                {rule.approval === "each_time" && rule.status === "active" && <li className="font-medium text-ink">{a.eachTimeNote}</li>}
              </ul>

              {confirmDelete === rule.id ? (
                <div className="mt-3 rounded-xl bg-canvas p-3 text-sm">
                  <p>{a.confirmDelete}</p>
                  <div className="mt-2 flex gap-2">
                    <button type="button" className="min-h-10 flex-1 rounded-lg bg-error px-3 font-medium text-white dark:text-[#171C46]" onClick={() => (void store.remove(rule.id), setConfirmDelete(null))}>
                      {a.delete}
                    </button>
                    <button type="button" className="min-h-10 flex-1 rounded-lg border border-line bg-surface px-3 font-medium" onClick={() => setConfirmDelete(null)}>
                      {a.cancel}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="mt-3 flex flex-wrap gap-2">
                  {rule.status === "active" && rule.approval === "each_time" && store.mode === "api" && (
                    <CheckNow store={store} t={t} ruleId={rule.id} sourceName={store.accountName(rule.sourceAccountId)} onOpenPayment={onOpenPayment} />
                  )}
                  {rule.status === "active" && (
                    <ActionButton onClick={() => void store.pause(rule.id)}>{a.pause}</ActionButton>
                  )}
                  {rule.status === "paused" && (
                    <ActionButton primary onClick={() => void store.resume(rule.id)}>{a.resume}</ActionButton>
                  )}
                  {(rule.status === "draft" || rule.status === "suspended") && (
                    <ActionButton primary onClick={() => void store.activate(rule.id)}>{a.turnOn}</ActionButton>
                  )}
                  <ActionButton onClick={() => setEditing(rule)} label={a.edit}>
                    <Pencil {...ICON} size={16} />
                  </ActionButton>
                  <ActionButton onClick={() => setConfirmDelete(rule.id)} label={a.delete}>
                    <Trash2 {...ICON} size={16} />
                  </ActionButton>
                </div>
              )}
            </li>
          ))}
        </ul>

        <h2 className="mt-6 text-lg font-semibold">{a.balances}</h2>
        <ul className="mt-2 divide-y divide-line rounded-2xl glass text-sm">
          {state.accounts
            .filter((acc) => ruleAccounts.has(acc.id) || state.automation.rules.length === 0)
            .map((acc) => (
              <li key={acc.id} className="flex items-center justify-between px-4 py-2.5">
                <span>{acc.name}</span>
                <Money amount={acc.balance} className="font-medium" />
              </li>
            ))}
        </ul>

        <h2 className="mt-6 text-lg font-semibold">{a.history}</h2>
        {state.log.length === 0 ? (
          <p className="mt-2 text-sm text-muted">{a.noHistory}</p>
        ) : (
          <ol className="mt-2 space-y-2" aria-live="polite">
            {state.log.map((entry, i) => (
              <li key={state.log.length - i} className="rounded-xl border border-line bg-surface px-3 py-2 text-sm">
                <p>{logText(entry, t)}</p>
                <p className="mt-0.5 text-xs text-muted">{formatTime(entry.at)}</p>
              </li>
            ))}
          </ol>
        )}
      </main>

      {editing && (
        <RuleEditor
          store={store}
          t={t}
          rule={editing === "new" ? null : editing}
          drafted={editing === "new" ? drafted : null}
          changes={changing && editing !== "new" ? (control?.changes ?? null) : null}
          onClose={() => {
            setEditing(null);
            if (drafted) onDraftDone?.();
            if (changing) {
              setChanging(false);
              onControlDone?.();
            }
          }}
        />
      )}
    </div>
  );
}

function ActionButton({ children, onClick, primary = false, label }: { children: React.ReactNode; onClick: () => void; primary?: boolean; label?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`flex min-h-10 min-w-10 items-center justify-center rounded-lg px-3 text-sm font-medium ${
        primary ? "bg-brand text-white dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]" : "border border-line bg-surface text-ink"
      }`}
    >
      {children}
    </button>
  );
}

function logText(entry: LogEntry, t: Strings): string {
  const l = t.automation.log;
  switch (entry.kind) {
    case "incoming":
      return l.incoming(formatCedis(entry.amount), entry.accountName);
    case "planned": {
      const [amount, fee] = [formatCedis(entry.amount), formatCedis(entry.fee)];
      switch (entry.result) {
        case "moved":
          return l.planned(entry.ruleName, amount, fee, entry.destinationName);
        case "waiting":
          return l.sweepWaiting(entry.ruleName, amount, fee, entry.destinationName);
        case "not_sent": {
          const reasons: Record<string, string> = t.automation.sweepReasons;
          return l.sweepNotSent(entry.ruleName, amount, entry.destinationName, reasons[entry.reason ?? "failed"] ?? t.automation.sweepReasons.failed);
        }
        default:
          return l.plannedNotSent(entry.ruleName, amount, fee, entry.destinationName);
      }
    }
    case "skipped":
      return l.skipped(entry.ruleName, t.automation.reasons[entry.reason as keyof Strings["automation"]["reasons"]] ?? "");
    case "duplicate":
      return l.duplicate;
    case "paused_all":
      return l.paused_all;
    default:
      return l[entry.kind](entry.ruleName);
  }
}
