import { CircleCheck, CircleX, Clock, Lock } from "lucide-react";
import type { Transaction } from "../../../../src/lifecycle.js";
import type { Prepared, Result } from "../../voice/session";
import { formatTime, type Strings } from "../../i18n";
import { ICON } from "../icon";
import { Money } from "../Money";

type Props = {
  result: Result;
  prepared: Prepared | null;
  transaction: Transaction | null;
  t: Strings;
  onNew: () => void;
};

export function ResultCard({ result, prepared, transaction, t, onNew }: Props) {
  if (result.status === "successful" && prepared) {
    return (
      <section className="rounded-[20px] border border-line bg-surface p-5 text-center" aria-labelledby="result-title">
        <span className="mx-auto grid size-14 place-items-center rounded-full bg-success/10 text-success">
          <CircleCheck {...ICON} size={32} />
        </span>
        <h2 id="result-title" className="mt-3 text-lg font-semibold">
          {t.voice.successTitle}
        </h2>
        <p className="mt-1 text-[28px] font-bold">
          <Money amount={prepared.total} />
        </p>
        <p className="text-sm text-muted">
          {t.voice.paidTo} {prepared.recipientName} · {prepared.network}
        </p>
        <p className="money mt-3 text-xs text-muted">
          {t.voice.reference}: {result.providerReference}
        </p>
        <button type="button" onClick={onNew} className="mt-4 min-h-12 w-full rounded-2xl border border-line text-base font-medium hover:border-ink">
          {t.voice.newRequest}
        </button>
      </section>
    );
  }

  const delayed = result.status === "pending" || result.status === "unknown";
  const tone = delayed ? "text-warning bg-warning/[0.06]" : "text-error bg-error/10";
  const Icon = delayed ? Clock : CircleX;

  return (
    <section className="rounded-[20px] border border-line bg-surface p-5" aria-labelledby="result-title">
      <div className="flex items-center gap-3">
        <span className={`grid size-11 shrink-0 place-items-center rounded-full ${tone}`}>
          <Icon {...ICON} size={24} />
        </span>
        <h2 id="result-title" className={`text-base font-semibold ${delayed ? "text-warning" : "text-error"}`}>
          {delayed ? t.voice.delayedTitle : t.voice.failedTitle}
        </h2>
      </div>

      {result.providerReference && (
        <p className="money mt-3 text-sm">
          <span className="text-muted">{t.voice.reference}:</span> {result.providerReference}
        </p>
      )}

      {transaction && transaction.history.length > 0 && (
        <div className="mt-3">
          <h3 className="text-xs font-semibold tracking-wide text-muted uppercase">{t.voice.timeline}</h3>
          <ol className="mt-2 space-y-1.5 border-l-2 border-line pl-3 text-sm">
            {/* Only real state changes (a fee quote keeps the same state). */}
            {transaction.history.filter((entry) => entry.from !== entry.to).map((entry, i) => (
              <li key={i} className="flex justify-between gap-2">
                <span>{t.voice.states[entry.to]}</span>
                <span className="money text-xs text-muted">{formatTime(entry.at)}</span>
              </li>
            ))}
          </ol>
        </div>
      )}

      {result.retryAllowed ? (
        <button type="button" onClick={onNew} className="mt-4 min-h-12 w-full rounded-2xl border border-line text-base font-medium hover:border-ink">
          {t.voice.tryAgain}
        </button>
      ) : (
        <p className="mt-4 flex items-start gap-2 rounded-xl bg-canvas p-3 text-sm text-muted">
          <Lock {...ICON} size={16} className="mt-0.5 shrink-0" />
          {t.voice.retryLocked}
        </p>
      )}
    </section>
  );
}
