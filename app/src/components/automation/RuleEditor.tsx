import { useEffect, useState, useSyncExternalStore } from "react";
import { X } from "lucide-react";
import type { BalanceCapRule, FeeHandling } from "../../../../src/automation.js";
import { formatCedis, parseCedis } from "../../../../src/money.js";
import type { AutomationBackend, DraftInput, PreviewDecision, PreviewResult } from "../../automation/store";
import type { Strings } from "../../i18n";
import type { RuleHandoff } from "../../voice/session";
import { ICON } from "../icon";

type Props = {
  store: AutomationBackend;
  t: Strings;
  rule: BalanceCapRule | null;
  /** A new rule the assistant drafted from what the user said. Nothing is saved until they tap a button. */
  drafted?: RuleHandoff | null;
  /** Changes the assistant heard for this existing rule ("keep 500 instead"): filled in, not saved. */
  changes?: RuleHandoff | null;
  onClose: () => void;
};

/** Create or edit a balance-cap rule, with a live preview of where the money goes. */
export function RuleEditor({ store, t, rule, drafted = null, changes = null, onClose }: Props) {
  const e = t.automation.editor;
  const accounts = store.getState().accounts;
  const owned = (id: string | null | undefined) => (id && accounts.some((a) => a.id === id) ? id : null);
  const draftSource = owned(drafted?.sourceAccountId);
  const draftDestination = owned(drafted?.destinationAccountId);
  const startSource = rule?.sourceAccountId ?? draftSource ?? "mtn-momo-main";
  const missing = drafted
    ? [
        ...(draftSource ? [] : [e.missingParts.source]),
        ...(draftDestination ? [] : [e.missingParts.destination]),
        ...(drafted.keep === null ? [e.missingParts.keep] : []),
      ]
    : [];
  const [name, setName] = useState(rule?.name ?? (store.getState().automation.rules.length === 0 ? "Wallet Balance Protection" : `Rule ${store.getState().automation.rules.length + 1}`));
  const [source, setSource] = useState(startSource);
  // A drafted rule that didn't say where the extra goes starts with nothing chosen ("").
  const [destination, setDestination] = useState(
    owned(changes?.destinationAccountId) ??
      rule?.destinationAccountId ??
      draftDestination ??
      (drafted ? "" : null) ??
      (startSource === "gcb-savings" ? (accounts.find((a) => a.id !== startSource)?.id ?? "gcb-savings") : "gcb-savings"),
  );
  // A drafted rule leaves unsaid amounts empty, so the user fills them in rather than accepting a guess.
  const [keep, setKeep] = useState(changes?.keep != null ? (changes.keep / 100).toString() : rule ? (rule.maxBalance / 100).toString() : drafted ? (drafted.keep === null ? "" : (drafted.keep / 100).toString()) : "1000");
  // A rule needs a limit before it can be switched on (the provider's standing approval needs a ceiling).
  const [limit, setLimit] = useState(
    changes?.dailyLimit != null ? (changes.dailyLimit / 100).toString() : rule ? (rule.dailyLimit === null ? "" : (rule.dailyLimit / 100).toString()) : drafted?.dailyLimit != null ? (drafted.dailyLimit / 100).toString() : "5000",
  );
  const [feeHandling, setFeeHandling] = useState<FeeHandling>(rule?.feeHandling ?? "from_transfer");
  const [busy, setBusy] = useState(false);
  // After a first save, later saves update the same rule instead of adding duplicates.
  const [savedId, setSavedId] = useState<string | null>(rule?.id ?? null);
  const { error } = useSyncExternalStore(store.subscribe, store.getState);

  const parsed = parseCedis(keep);
  const parsedLimit = limit.trim() === "" ? null : parseCedis(limit);
  const limitOk = parsedLimit === null || (parsedLimit.ok && parsedLimit.pesewas > 0);
  const input: DraftInput | null =
    parsed.ok && limitOk && destination !== ""
      ? { name, sourceAccountId: source, destinationAccountId: destination, maxBalance: parsed.pesewas, dailyLimit: parsedLimit?.ok ? parsedLimit.pesewas : null, feeHandling }
      : null;
  const inputKey = JSON.stringify(input);
  const sourceName = store.accountName(source);
  const destinationName = store.accountName(destination);

  // The preview comes from the store: computed in the browser, or by the server in API mode.
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  useEffect(() => {
    if (!input) return setPreview(null);
    let live = true;
    const timer = setTimeout(() => void store.preview(input).then((result) => live && setPreview(result)), store.mode === "api" ? 200 : 0);
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // inputKey stands for input (a new object every render)
  }, [store, inputKey]);

  const save = async (activate: boolean) => {
    if (!input) return;
    setBusy(true);
    const id = await store.saveDraft(input, savedId ?? undefined);
    if (id) setSavedId(id);
    const ok = id !== null && (!activate || (await store.activate(id)));
    setBusy(false);
    if (ok) onClose();
  };

  const field = "mt-1 min-h-11 w-full rounded-xl border border-line bg-canvas px-3 text-ink";
  const rows: Array<{ label: string; decision: PreviewDecision }> = preview?.ok
    ? [
        ...(preview.now ? [{ label: e.now(formatCedis(preview.now.balance)), decision: preview.now.decision }] : []),
        ...preview.scenarios.map((s) => ({ label: e.scenario(formatCedis(s.start), formatCedis(s.incoming)), decision: s.decision })),
      ]
    : [];

  return (
    <div className="absolute inset-0 z-30 flex items-end bg-black/40" role="dialog" aria-modal="true" aria-labelledby="rule-editor-title">
      <div className="max-h-[92%] w-full overflow-y-auto rounded-t-3xl bg-surface px-5 pt-4 pb-6">
        <div className="flex items-center justify-between">
          <h2 id="rule-editor-title" className="text-lg font-semibold">
            {rule ? e.editTitle : e.newTitle}
          </h2>
          <button type="button" onClick={() => (store.clearError(), onClose())} aria-label={t.automation.cancel} className="grid size-10 place-items-center rounded-full text-muted hover:text-ink">
            <X {...ICON} size={20} />
          </button>
        </div>

        {drafted && (
          <div role="note" className="mt-3 rounded-xl border border-accent/40 bg-accent/10 p-3 text-sm">
            <p className="font-semibold">{e.draftedTitle}</p>
            <p className="mt-1">{e.drafted}</p>
            {missing.length > 0 && <p className="mt-1 font-medium">{e.draftedMissing(missing)}</p>}
          </div>
        )}
        <label className="mt-3 block text-sm font-medium">
          {e.name}
          <input className={field} value={name} onChange={(ev) => setName(ev.target.value)} maxLength={60} />
        </label>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <label className="block text-sm font-medium">
            {e.from}
            <select className={field} value={source} onChange={(ev) => setSource(ev.target.value)}>
              {accounts.map((acc) => (
                <option key={acc.id} value={acc.id}>{acc.name}</option>
              ))}
            </select>
          </label>
          <label className="block text-sm font-medium">
            {e.to}
            <select className={field} value={destination} onChange={(ev) => setDestination(ev.target.value)} aria-invalid={destination === ""}>
              {destination === "" && <option value="" disabled>{e.chooseAccount}</option>}
              {accounts.filter((acc) => acc.id !== source).map((acc) => (
                <option key={acc.id} value={acc.id}>{acc.name}</option>
              ))}
            </select>
          </label>
        </div>
        <label className="mt-3 block text-sm font-medium">
          {e.keep}
          <input className={`${field} money`} inputMode="decimal" value={keep} onChange={(ev) => setKeep(ev.target.value)} aria-invalid={keep.trim() !== "" && !parsed.ok} />
        </label>
        {keep.trim() !== "" && !parsed.ok && <p className="mt-1 text-sm text-error">{e.invalidAmount}</p>}
        <label className="mt-3 block text-sm font-medium">
          {e.dailyLimit}
          <input className={`${field} money`} inputMode="decimal" value={limit} onChange={(ev) => setLimit(ev.target.value)} aria-invalid={!limitOk} aria-describedby="limit-hint" />
        </label>
        <p id="limit-hint" className={`mt-1 text-sm ${limitOk ? "text-muted" : "text-error"}`}>
          {limitOk ? e.dailyLimitHint : e.invalidAmount}
        </p>

        <fieldset className="mt-3">
          <legend className="text-sm font-medium">{e.fee}</legend>
          {(["from_transfer", "from_source"] as const).map((option) => (
            <label key={option} className="mt-1 flex min-h-10 items-center gap-2 text-sm">
              <input type="radio" name="fee" checked={feeHandling === option} onChange={() => setFeeHandling(option)} className="size-4 accent-[var(--color-brand)] dark:accent-[var(--color-accent)]" />
              {option === "from_transfer" ? t.automation.feeFromTransfer : t.automation.feeFromSource}
            </label>
          ))}
        </fieldset>

        <section className="mt-4 rounded-2xl bg-canvas p-4" aria-labelledby="preview-heading">
          <h3 id="preview-heading" className="font-semibold">{e.preview}</h3>
          {preview && !preview.ok ? (
            <p className="mt-1 text-sm text-error">{preview.message}</p>
          ) : (
            <>
              <p className="mt-1 text-sm text-muted">{e.previewIntro}</p>
              <ul className="mt-2 space-y-2 text-sm">
                {rows.map(({ label, decision }) => (
                  <li key={label} className="rounded-xl bg-surface px-3 py-2">
                    <p className="font-medium">{label}</p>
                    {decision.moves ? (
                      <p className="money text-muted">
                        {e.sends(formatCedis(decision.amount), formatCedis(decision.fee), destinationName)} · {e.keeps(formatCedis(decision.keeps))}
                      </p>
                    ) : (
                      <p className="text-muted">
                        {e.nothing}: {t.automation.reasons[decision.reason]}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        {rule?.status === "active" && <p className="mt-3 text-sm text-muted">{e.editWarning}</p>}
        <p className="mt-3 text-xs text-muted">{e.approveNote(sourceName)}</p>

        {error && (
          <p role="alert" className="mt-3 rounded-xl border border-error/30 bg-error/5 p-3 text-sm text-error">
            {error}
          </p>
        )}

        <div className="mt-4 flex flex-col gap-2">
          <button
            type="button"
            disabled={!preview?.ok || busy}
            onClick={() => void save(true)}
            className="min-h-12 rounded-xl bg-brand px-4 font-medium text-white disabled:opacity-50 dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]"
          >
            {t.automation.turnOn}
          </button>
          <button
            type="button"
            disabled={!preview?.ok || busy}
            onClick={() => void save(false)}
            className="min-h-12 rounded-xl border border-line px-4 font-medium disabled:opacity-50"
          >
            {e.saveDraft}
          </button>
        </div>
      </div>
    </div>
  );
}
