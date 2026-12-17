import { useEffect, useRef, useState } from "react";
import { CircleCheck, Copy, Download, FileText } from "lucide-react";
import { dossierToText, type DisputeDossier } from "../../../src/dispute.js";
import { formatTime, type Strings } from "../i18n";
import { ICON } from "./icon";
import { Money } from "./Money";

type Props = {
  dossier: DisputeDossier;
  /** Set once the dispute has been submitted. */
  caseId: string | null;
  t: Strings;
  onSubmit: () => void;
  onClose: () => void;
};

/** The dispute evidence package (addendum §2), ready to copy, download or submit. */
export function DossierSheet({ dossier, caseId, t, onSubmit, onClose }: Props) {
  const [copy, setCopy] = useState<"idle" | "copied" | "failed">("idle");
  const body = useRef<HTMLDivElement>(null);
  // Show the "Dispute submitted" confirmation, which sits at the top.
  useEffect(() => {
    if (caseId) body.current?.scrollTo({ top: 0, behavior: "smooth" });
  }, [caseId]);
  const tx = dossier.transaction;

  const copyText = async () => {
    try {
      await navigator.clipboard.writeText(dossierToText(dossier));
      setCopy("copied");
    } catch {
      setCopy("failed");
    }
  };

  const download = () => {
    const blob = new Blob([JSON.stringify(dossier, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${dossier.dossierId}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const facts: [string, React.ReactNode][] = [
    [t.voice.reference, <span className="money break-all">{tx.providerReference}</span>],
    [t.dispute.internalId, <span className="money">{tx.internalId}</span>],
    [t.voice.amount, <Money amount={tx.amountMinor} />],
    [t.voice.fee, <Money amount={tx.feeMinor} />],
    [t.voice.total, <Money amount={tx.totalMinor} className="font-semibold" />],
    [t.voice.from, `${dossier.source.institutionName} ${dossier.source.accountMasked}`],
    [t.voice.to, `${dossier.destination.institutionName} ${dossier.destination.accountMasked}`],
    [t.dispute.submittedAt, <span className="money">{formatTime(tx.submittedAt)}</span>],
    [t.dispute.status, t.voice.states[tx.status]],
    [t.dispute.retryLocked, dossier.retryLocked ? t.dispute.yes : t.dispute.no],
  ];

  return (
    <div className="absolute inset-0 z-30 flex items-end bg-black/40" role="dialog" aria-modal="true" aria-labelledby="dossier-title">
      <div className="flex max-h-[92%] w-full flex-col rounded-t-[24px] bg-surface">
        <div className="flex items-center gap-2 px-5 pt-5">
          <FileText {...ICON} size={20} />
          <h2 id="dossier-title" className="flex-1 text-lg font-semibold">
            {t.dispute.title}
          </h2>
          <span className="rounded-full border border-warning/40 px-2 py-0.5 text-[0.6875rem] font-semibold text-warning uppercase">
            {t.demoMode}
          </span>
        </div>

        <div ref={body} className="flex-1 overflow-y-auto px-5 pt-3 pb-4">
          {caseId ? (
            <div role="status" className="rounded-2xl bg-success/10 p-4 text-success">
              <p className="flex items-center gap-2 font-semibold">
                <CircleCheck {...ICON} size={20} />
                {t.dispute.submittedTitle}
              </p>
              <p className="money mt-1 text-sm">
                {t.dispute.caseNumber}: {caseId}
              </p>
              <p className="mt-2 text-sm text-ink">{t.dispute.notify}</p>
            </div>
          ) : (
            <p className="text-sm text-muted">{t.dispute.intro}</p>
          )}

          {/* The summary is written for support agents, so it stays in English. */}
          <p className="mt-3 rounded-xl bg-canvas p-3 text-sm leading-[1.45]" lang="en">
            {dossier.summary}
          </p>

          <dl className="mt-3 divide-y divide-line text-sm">
            {facts.map(([label, value]) => (
              <div key={label} className="flex justify-between gap-3 py-2">
                <dt className="shrink-0 text-muted">{label}</dt>
                <dd className="text-right">{value}</dd>
              </div>
            ))}
          </dl>

          <p className="mt-2 text-xs text-muted">{t.dispute.evidence(dossier.events.length, dossier.providerCallbacks.length)}</p>

          <details className="mt-3 rounded-xl border border-line">
            <summary className="min-h-11 cursor-pointer px-3 py-2.5 text-sm font-medium">{t.dispute.technical}</summary>
            <pre className="money max-h-56 overflow-auto px-3 pb-3 text-[0.6875rem] leading-snug" lang="en">
              {JSON.stringify(dossier, null, 2)}
            </pre>
          </details>
        </div>

        <div className="border-t border-line px-5 pt-3 pb-[max(env(safe-area-inset-bottom),16px)]">
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={copyText} className="flex min-h-12 items-center justify-center gap-2 rounded-2xl border border-line text-sm font-medium" aria-live="polite">
              <Copy {...ICON} size={16} />
              {copy === "copied" ? t.dispute.copied : copy === "failed" ? t.dispute.copyFailed : t.dispute.copy}
            </button>
            <button type="button" onClick={download} className="flex min-h-12 items-center justify-center gap-2 rounded-2xl border border-line text-sm font-medium">
              <Download {...ICON} size={16} />
              {t.dispute.download}
            </button>
          </div>
          {caseId ? (
            <button type="button" onClick={onClose} className="mt-2 min-h-12 w-full rounded-2xl border border-line text-base font-medium">
              {t.dispute.close}
            </button>
          ) : (
            <div className="mt-2 grid grid-cols-[auto_1fr] gap-2">
              <button type="button" onClick={onClose} className="min-h-12 rounded-2xl border border-line px-4 text-base font-medium">
                {t.dispute.close}
              </button>
              <button
                type="button"
                onClick={onSubmit}
                className="min-h-12 rounded-2xl bg-brand text-base font-medium text-hero-text hover:opacity-90 dark:bg-accent dark:text-[#171C46]"
              >
                {t.dispute.submit}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
