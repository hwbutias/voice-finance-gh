import { CircleCheck, CircleX, Clock, FileText, Lock, RefreshCw } from "lucide-react";
import { add } from "../../../../src/money.js";
import type { Transaction } from "../../../../src/lifecycle.js";
import type { Receipt } from "../../../../src/receipts.js";
import type { Prepared, Result } from "../../voice/session";
import { ReceiptButton } from "../ReceiptSheet";
import { formatTime, type Strings } from "../../i18n";
import { ICON } from "../icon";
import { Money } from "../Money";

type Props = {
  result: Result;
  prepared: Prepared | null;
  transaction: Transaction | null;
  t: Strings;
  onNew?: () => void;
  /** Delayed payments: ask the provider again (PRD §35). */
  onCheckStatus?: () => void;
  /** Delayed payments: open the dispute dossier (addendum §2). */
  onDossier?: () => void;
  disputeCaseId?: string | null;
  /** e.g. "MTN MoMo → GCB Bank"; defaults to the prepared recipient. */
  route?: string;
  /** Successful payments: load the receipt (TXN-07). */
  onReceipt?: () => Promise<Receipt | null>;
};

export function ResultCard({ result, prepared, transaction, t, onNew, onCheckStatus, onDossier, disputeCaseId = null, route, onReceipt }: Props) {
  if (result.status === "successful" && prepared) {
    return (
      <section className="rounded-[20px] glass p-5 text-center" aria-labelledby="result-title">
        <span className="mx-auto grid size-14 place-items-center rounded-full bg-success/10 text-success">
          <CircleCheck {...ICON} size={32} />
        </span>
        <h2 id="result-title" className="mt-3 text-lg font-semibold">
          {t.voice.successTitle}
        </h2>
        <p className="mt-1 text-[1.75rem] font-bold">
          <Money amount={prepared.total} />
        </p>
        <p className="text-sm text-muted">
          {t.voice.paidTo} {prepared.recipientName} · {prepared.network}
        </p>
        <p className="money mt-3 text-xs text-muted">
          {t.voice.reference}: {result.providerReference}
        </p>
        {onReceipt && (
          <div className="mt-4 space-y-2">
            <ReceiptButton load={onReceipt} t={t} />
          </div>
        )}
        <button type="button" onClick={() => onNew?.()} className={`${onReceipt ? "mt-2" : "mt-4"} min-h-12 w-full rounded-2xl border border-line text-base font-medium hover:border-ink`}>
          {t.voice.newRequest}
        </button>
      </section>
    );
  }

  const delayed = result.status === "pending" || result.status === "unknown" || transaction?.status === "disputed";
  const total = transaction && transaction.details.fee !== null ? add(transaction.details.amount, transaction.details.fee) : null;
  const routeText = route ?? (prepared ? `${prepared.sourceName} → ${prepared.recipientName} · ${prepared.network}` : null);
  const tone = delayed ? "text-warning bg-warning/[0.06]" : "text-error bg-error/10";
  const Icon = delayed ? Clock : CircleX;

  return (
    <section className="rounded-[20px] glass p-5" aria-labelledby="result-title">
      <div className="flex items-center gap-3">
        <span className={`grid size-11 shrink-0 place-items-center rounded-full ${tone}`}>
          <Icon {...ICON} size={24} />
        </span>
        <h2 id="result-title" className={`text-base font-semibold ${delayed ? "text-warning" : "text-error"}`}>
          {delayed ? t.voice.delayedTitle : t.voice.failedTitle}
        </h2>
      </div>

      {total !== null && delayed && (
        <div className="mt-3">
          <p className="text-[1.75rem] leading-tight font-bold">
            <Money amount={total} />
          </p>
          {routeText && <p className="text-sm text-muted">{routeText}</p>}
        </div>
      )}

      {disputeCaseId && (
        <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-brand/10 px-2.5 py-1 text-xs font-medium dark:bg-white/10">
          <FileText {...ICON} size={14} />
          {transaction?.status === "disputed" ? t.dispute.open : t.dispute.resolved} · <span className="money">{disputeCaseId}</span>
        </p>
      )}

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

      {delayed && (onCheckStatus || onDossier) && (
        <div className="mt-4 space-y-2">
          {onDossier && (
            <button
              type="button"
              onClick={onDossier}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-brand text-base font-medium text-hero-text hover:opacity-90 dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]"
            >
              <FileText {...ICON} size={18} />
              {disputeCaseId ? t.dispute.view : t.dispute.generate}
            </button>
          )}
          {onCheckStatus && (
            <button
              type="button"
              onClick={onCheckStatus}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl border border-line text-base font-medium hover:border-ink"
            >
              <RefreshCw {...ICON} size={18} />
              {t.dispute.checkStatus}
            </button>
          )}
        </div>
      )}

      {result.retryAllowed && onNew ? (
        <button type="button" onClick={onNew} className="mt-4 min-h-12 w-full rounded-2xl border border-line text-base font-medium hover:border-ink">
          {t.voice.tryAgain}
        </button>
      ) : result.retryAllowed ? null : (
        <p className="mt-4 flex items-start gap-2 rounded-xl bg-canvas p-3 text-sm text-muted">
          <Lock {...ICON} size={16} className="mt-0.5 shrink-0" />
          {t.voice.retryLocked}
        </p>
      )}
    </section>
  );
}
