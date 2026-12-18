import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ArrowLeft, Flag, PauseCircle, PlayCircle, ShieldAlert, ShieldCheck } from "lucide-react";
import type { PauseDuration } from "../../../../src/risk.js";
import type { Strings } from "../../i18n";
import type { FraudReason, SafetyBackend } from "../../safety/store";
import { ICON } from "../icon";

type Props = {
  store: SafetyBackend;
  t: Strings;
  /** Start at the report form (the assistant sent the user here). */
  startOnReport?: boolean;
  onBack: () => void;
};

const REASONS: FraudReason[] = ["pressured", "unknown_person", "account_misuse", "scam_warning", "other"];
const DURATIONS: PauseDuration[] = ["1h", "24h", "until_resumed"];

const at = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Accra" }) : null;
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Accra" });

/** FRAUD-001: pause sending, report a scam or misuse, and safety tips. */
export function SafetyScreen({ store, t, startOnReport = false, onBack }: Props) {
  const state = useSyncExternalStore(store.subscribe, store.getState);
  const s = t.safety;
  const [reason, setReason] = useState<FraudReason | null>(null);
  const [sent, setSent] = useState<FraudReason | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reportRef = useRef<HTMLElement>(null);
  useEffect(() => void store.load(), [store]);
  useEffect(() => {
    if (startOnReport) reportRef.current?.scrollIntoView({ block: "start" });
  }, [startOnReport]);

  const errorText = (code: string) => (code in s.errors ? s.errors[code as keyof typeof s.errors] : s.errors.failed);
  const pause = state.pause;

  const doPause = async (d: PauseDuration) => {
    const r = await store.pause(d);
    setError(r.ok ? null : errorText(r.error));
  };
  const doResume = async () => {
    const r = await store.resume();
    setError(r.ok ? null : errorText(r.error));
  };
  const send = async () => {
    if (!reason) return;
    const r = await store.report(reason);
    if (r.ok) {
      setSent(reason);
      setReason(null);
      setError(null);
    } else setError(errorText(r.error));
  };

  return (
    <div className="flex h-full flex-col bg-canvas">
      <header className="flex items-center gap-2 px-3 pt-3 pb-2">
        <button type="button" onClick={onBack} aria-label={t.accounts.back} className="grid size-12 place-items-center rounded-full hover:bg-line/60 focus-visible:outline-2 focus-visible:outline-accent">
          <ArrowLeft {...ICON} size={22} />
        </button>
        <h1 className="flex-1 text-base font-semibold">{s.title}</h1>
      </header>
      <main className="flex-1 overflow-y-auto px-5 pb-8">
        {store.mode === "local" && <p className="rounded-xl border border-dashed border-line p-3 text-xs text-muted">{s.demoNote}</p>}
        {(error ?? state.error) && (
          <p role="alert" className="mt-3 rounded-xl border border-error/30 bg-error/5 p-3 text-sm text-error">
            {error ?? errorText(state.error!)}
          </p>
        )}

        {/* Pause sending (temporary restriction) */}
        <section aria-labelledby="pause-title" className={`mt-3 rounded-2xl p-4 ${pause ? "border-2 border-error/60 bg-error/[0.05]" : "bg-surface"}`}>
          <h2 id="pause-title" className={`flex items-center gap-2 text-sm font-semibold ${pause ? "text-error" : ""}`}>
            {pause ? <ShieldAlert {...ICON} size={18} /> : <ShieldCheck {...ICON} size={18} className="text-success" />}
            {pause ? (pause.kind === "self" ? s.status.self(at(pause.endsAt)) : s.status.automatic(at(pause.endsAt))) : s.status.active}
          </h2>
          <p className="mt-1 text-sm text-muted">{pause ? (pause.kind === "automatic" ? s.status.automaticHint : s.status.pausedHint) : s.status.activeHint}</p>
          {pause?.kind === "automatic" && <p className="mt-1 text-sm text-muted">{s.status.pausedHint}</p>}
          {!pause && (
            <div role="group" aria-label={s.pause} className="mt-3">
              <p className="flex items-center gap-1.5 text-sm font-medium">
                <PauseCircle {...ICON} size={16} />
                {s.pause}
              </p>
              <div className="mt-2 grid grid-cols-3 gap-2">
                {DURATIONS.map((d) => (
                  <button key={d} type="button" disabled={state.busy} onClick={() => void doPause(d)} className="min-h-12 rounded-xl border border-line px-2 text-sm font-medium hover:border-error hover:text-error disabled:opacity-40">
                    {s.durations[d]}
                  </button>
                ))}
              </div>
            </div>
          )}
          {pause?.kind === "self" && (
            <button type="button" disabled={state.busy} onClick={() => void doResume()} className="mt-3 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-line text-sm font-medium hover:border-ink disabled:opacity-40">
              <PlayCircle {...ICON} size={16} />
              {s.resume}
            </button>
          )}
        </section>

        {/* Report */}
        <section ref={reportRef} aria-labelledby="report-title" className="mt-3 rounded-2xl bg-surface p-4">
          <h2 id="report-title" className="flex items-center gap-2 text-sm font-semibold">
            <Flag {...ICON} size={16} />
            {s.reportTitle}
          </h2>
          <p className="mt-1 text-xs text-muted">{s.reportHint}</p>
          <fieldset className="mt-3 space-y-1">
            <legend className="sr-only">{s.reportTitle}</legend>
            {REASONS.map((r) => (
              <label key={r} className="flex min-h-11 items-center gap-3 rounded-xl px-2 text-sm hover:bg-line/40">
                <input type="radio" name="fraud-reason" value={r} checked={reason === r} onChange={() => setReason(r)} className="size-5 accent-[var(--color-brand)]" />
                {s.reasons[r]}
              </label>
            ))}
          </fieldset>
          <button type="button" disabled={!reason || state.busy} onClick={() => void send()} className="mt-3 min-h-12 w-full rounded-2xl bg-brand text-sm font-medium text-white disabled:opacity-40 dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]">
            {s.send}
          </button>
          {sent && (
            <p role="status" className="mt-2 text-sm text-success">
              {s.sent} {sent === "account_misuse" && <span className="block text-muted">{s.misuseTip}</span>}
            </p>
          )}
          {state.reports.length > 0 && (
            <div className="mt-4">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">{s.reportsTitle}</h3>
              <ul className="mt-1 divide-y divide-line text-sm">
                {state.reports.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-3 py-2">
                    <span>
                      {s.reasons[r.reason]}
                      <span className="block text-xs text-muted">{day(r.createdAt)}</span>
                    </span>
                    <span className={`shrink-0 text-xs ${r.status === "open" ? "text-warning" : "text-success"}`}>{s.reportStatus[r.status]}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        {/* Safety education */}
        <section aria-labelledby="tips-title" className="mt-3 rounded-2xl bg-surface p-4">
          <h2 id="tips-title" className="text-sm font-semibold">
            {s.tipsTitle}
          </h2>
          <ul className="mt-2 list-disc space-y-2 pl-5 text-sm">
            {s.tips.map((tip) => (
              <li key={tip}>{tip}</li>
            ))}
          </ul>
          <p className="mt-3 text-xs italic text-muted">{s.notProof}</p>
        </section>
      </main>
    </div>
  );
}
