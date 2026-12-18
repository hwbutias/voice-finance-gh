import { useEffect, useState } from "react";
import { BadgeCheck, Flag, PiggyBank, ShieldAlert, TriangleAlert } from "lucide-react";
import { formatCedis } from "../../../../src/money.js";
import type { RiskSignal } from "../../../../src/risk.js";
import type { Prepared } from "../../voice/session";
import type { Strings } from "../../i18n";
import { ICON } from "../icon";
import { Money } from "../Money";

type Props = {
  prepared: Prepared;
  changed: boolean;
  t: Strings;
  /** acknowledged: the user ticked the scam-warning box (FRAUD-001). */
  onConfirm: (acknowledged: boolean) => void;
  /** FRAUD-001: stop this payment and keep a scam report. */
  onReportScam: () => void;
  onChangeAmount: () => void;
  /** Pay from the cheaper account the card suggests (ROUTE-001). */
  onUseCheaper: () => void;
  onCancel: () => void;
  /** The chat home: one plain sentence and two buttons; the full table behind "Show details". Warnings always show. */
  plain?: boolean;
};

/** The last four digits of a masked number or account ("024 ••• 1250" → "1250"). */
export const endingOf = (masked: string): string => masked.replace(/\D/g, "").slice(-4);
/** "Ama Mensah" → "Ama"; a name in capitals from the provider stays as it came. */
const firstName = (name: string): string => name.trim().split(/\s+/)[0] ?? name;

/** Spec §4.3: financial facts first, no decoration. */
export function ConfirmCard({ prepared, changed, t, onConfirm, onReportScam, onChangeAmount, onUseCheaper, onCancel, plain = false }: Props) {
  const p = t.voice.plain;
  const r = t.voice.route;
  const { route, cheaper, risk } = prepared;
  // FRAUD-001: a high warning needs a deliberate tick before Confirm works.
  const mustAcknowledge = risk?.level === "high" && !risk.acknowledged;
  const [acknowledged, setAcknowledged] = useState(false);
  // A new quote (e.g. a changed amount) is a new decision.
  useEffect(() => setAcknowledged(false), [prepared.amount, prepared.fee, risk?.level]);
  // ROUTE-001: say how the account was picked, and how soon the money arrives.
  const why = [r.how[route.how], route.cheapest ? r.cheapestOf(route.usable) : null].filter(Boolean).join(": ");
  const rows: [string, React.ReactNode][] = [
    [t.voice.amount, <Money amount={prepared.amount} className="font-semibold" />],
    [
      t.voice.recipient,
      <span className="inline-flex items-center gap-1 font-medium">
        {prepared.recipientName}
        <span className="inline-flex items-center gap-0.5 text-xs text-success">
          <BadgeCheck {...ICON} size={14} />
          {t.voice.verified}
        </span>
      </span>,
    ],
    [prepared.bank ? t.voice.account : t.voice.mobile, <span className="money">{prepared.recipientMasked}</span>],
    [
      t.voice.from,
      <span className="block">
        <span className="font-medium">{prepared.sourceName}</span>
        <span className="block text-xs text-muted">{[why, route.arrival ? r.arrival[route.arrival] : null].filter(Boolean).join(" · ")}</span>
      </span>,
    ],
    [prepared.bank ? t.voice.bank : t.voice.to, prepared.network],
    [t.voice.fee, <Money amount={prepared.fee} />],
  ];

  return (
    <section aria-labelledby="confirm-title" className="rounded-[20px] glass p-5">
      <h2 id="confirm-title" className="text-lg font-semibold">
        {plain ? p.title : t.voice.confirmTitle}
      </h2>
      {plain && (
        <p className="mt-2 leading-[1.5]">
          <span className="font-medium">{p.sentence(formatCedis(prepared.amount), prepared.recipientName, endingOf(prepared.recipientMasked), prepared.network, prepared.bank === true)}</span>{" "}
          <span className="text-muted">
            {p.costs(prepared.sourceName, formatCedis(prepared.fee), formatCedis(prepared.total))}
            {prepared.note ? ` ${p.reference(prepared.note)}` : ""}
          </span>
        </p>
      )}

      {changed && (
        <p role="status" className="mt-3 flex items-start gap-2 rounded-xl bg-warning/[0.06] p-3 text-sm text-warning">
          <TriangleAlert {...ICON} size={16} className="mt-0.5 shrink-0" />
          {t.voice.changedNotice}
        </p>
      )}

      {prepared.expectedName && (
        <p role="alert" className="mt-3 flex items-start gap-2 rounded-xl border border-warning/50 bg-warning/[0.06] p-3 text-sm text-warning">
          <TriangleAlert {...ICON} size={16} className="mt-0.5 shrink-0" />
          {t.recipients.mismatch(prepared.expectedName, prepared.recipientName)}
        </p>
      )}

      {risk && risk.level !== "none" && <RiskNotice level={risk.level} signals={risk.signals} t={t} />}

      {cheaper && (
        <div className="mt-3 rounded-xl border border-accent/60 bg-accent/[0.06] p-3 text-sm">
          <p className="flex items-start gap-2">
            <PiggyBank {...ICON} size={16} className="mt-0.5 shrink-0" />
            <span>{r.cheaper(cheaper.name, formatCedis(cheaper.saving), formatCedis(cheaper.fee), cheaper.arrival ? r.arrival[cheaper.arrival] : null)}</span>
          </p>
          <button type="button" onClick={onUseCheaper} className="mt-2 min-h-11 w-full rounded-xl border border-line bg-surface text-sm font-medium hover:border-accent">
            {r.useCheaper(cheaper.name)}
          </button>
        </div>
      )}

      {plain ? (
        <details className="mt-3 text-sm">
          <summary className="min-h-10 cursor-pointer py-2 text-muted hover:text-ink">{p.details}</summary>
          <ConfirmTable rows={rows} t={t} total={prepared.total} />
        </details>
      ) : (
        <ConfirmTable rows={rows} t={t} total={prepared.total} />
      )}

      {mustAcknowledge && (
        <label className="mt-4 flex items-start gap-3 rounded-xl border border-line p-3 text-sm">
          <input
            type="checkbox"
            checked={acknowledged}
            onChange={(e) => setAcknowledged(e.target.checked)}
            className="mt-0.5 size-5 shrink-0 accent-[var(--color-brand)]"
          />
          <span>{t.voice.risk.acknowledge}</span>
        </label>
      )}

      {plain ? (
        <>
          <div className="mt-4 grid grid-cols-[1fr_1.6fr] gap-2">
            <button type="button" onClick={onCancel} className="min-h-12 rounded-2xl border border-line text-sm font-medium hover:border-error hover:text-error">
              {t.voice.cancel}
            </button>
            <button
              type="button"
              onClick={() => onConfirm(acknowledged)}
              disabled={mustAcknowledge && !acknowledged}
              className="min-h-12 rounded-2xl bg-brand px-3 text-base font-semibold text-white hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40 dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:shadow-[0_0_22px_-6px_rgba(23,107,255,0.7)]"
            >
              {p.send(firstName(prepared.recipientName))}
            </button>
          </div>
          {mustAcknowledge && !acknowledged && <p className="mt-1 text-center text-xs text-muted">{t.voice.risk.acknowledgeFirst}</p>}
          <p className="mt-3 text-xs text-muted">
            {p.pin} {p.sayYesNo}{" "}
            <button type="button" onClick={onChangeAmount} className="underline underline-offset-2 hover:text-ink">
              {t.voice.changeAmount}
            </button>
          </p>
        </>
      ) : (
      <>
      <button
        type="button"
        onClick={() => onConfirm(acknowledged)}
        disabled={mustAcknowledge && !acknowledged}
        aria-describedby={mustAcknowledge && !acknowledged ? "risk-ack-hint" : undefined}
        className="mt-4 min-h-12 w-full rounded-2xl bg-brand dark:bg-accent text-base font-medium text-hero-text dark:text-[#171C46] hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40"
      >
        {t.voice.confirmAndAuthorise}
      </button>
      {mustAcknowledge && !acknowledged && (
        <p id="risk-ack-hint" className="mt-1 text-center text-xs text-muted">
          {t.voice.risk.acknowledgeFirst}
        </p>
      )}
      <div className="mt-2 grid grid-cols-2 gap-2">
        <button type="button" onClick={onChangeAmount} className="min-h-12 rounded-2xl border border-line text-sm font-medium hover:border-ink">
          {t.voice.changeAmount}
        </button>
        <button type="button" onClick={onCancel} className="min-h-12 rounded-2xl border border-line text-sm font-medium hover:border-error hover:text-error">
          {t.voice.cancel}
        </button>
      </div>
      </>
      )}

      {risk && risk.level !== "none" && (
        <div className="mt-3">
          <button
            type="button"
            onClick={onReportScam}
            className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl border border-error/60 text-sm font-medium text-error hover:bg-error/[0.06]"
          >
            <Flag {...ICON} size={16} />
            {t.voice.risk.report}
          </button>
          <p className="mt-1 text-center text-xs text-muted">{t.voice.risk.reportHint}</p>
        </div>
      )}
    </section>
  );
}

/** FRAUD-001: plain reasons, a safety tip, and never a verdict. */
function RiskNotice({ level, signals, t }: { level: "caution" | "high"; signals: RiskSignal[]; t: Strings }) {
  const k = t.voice.risk;
  const reasons = signals.map((sig) => {
    switch (sig.code) {
      case "new_recipient":
        return k.signal.new_recipient;
      case "name_mismatch":
        return k.signal.name_mismatch;
      case "large_new_recipient":
        return k.signal.large_new_recipient(formatCedis(sig.amount));
      case "unusual_amount":
        return k.signal.unusual_amount(formatCedis(sig.amount), formatCedis(sig.typical));
      case "rapid_payments":
        return k.signal.rapid_payments(sig.count, sig.minutes);
      case "scam_words":
        return k.signal.scam_words[sig.pattern];
      case "new_device":
        return k.signal.new_device(sig.hours);
      case "failed_sign_ins":
        return k.signal.failed_sign_ins(sig.count);
      case "recent_declines":
        return k.signal.recent_declines(sig.count, sig.minutes);
    }
  });
  if (level === "caution") {
    return (
      <div role="note" className="mt-3 flex items-start gap-2 rounded-xl bg-warning/[0.06] p-3 text-sm text-warning">
        <TriangleAlert {...ICON} size={16} className="mt-0.5 shrink-0" />
        <span>
          <span className="font-medium">{k.cautionTitle}. </span>
          {reasons.join(" ")}
        </span>
      </div>
    );
  }
  return (
    <div role="alert" className="mt-3 rounded-xl border-2 border-error/70 bg-error/[0.05] p-4 text-sm">
      <p className="flex items-center gap-2 font-semibold text-error">
        <ShieldAlert {...ICON} size={18} className="shrink-0" />
        {k.title}
      </p>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        {reasons.map((reason) => (
          <li key={reason}>{reason}</li>
        ))}
      </ul>
      <ul className="mt-3 space-y-1 border-t border-error/20 pt-2 text-xs text-muted">
        {k.tips.map((tip) => (
          <li key={tip}>{tip}</li>
        ))}
      </ul>
      <p className="mt-2 text-xs italic text-muted">{k.notProof}</p>
    </div>
  );
}

function ConfirmTable({ rows, t, total }: { rows: [string, React.ReactNode][]; t: Strings; total: Prepared["total"] }) {
  return (
    <dl className="mt-3 divide-y divide-line text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="flex items-center justify-between gap-3 py-2.5">
          <dt className="text-muted">{label}</dt>
          <dd className="text-right">{value}</dd>
        </div>
      ))}
      <div className="flex items-center justify-between gap-3 pt-3">
        <dt className="font-semibold">{t.voice.total}</dt>
        <dd>
          <Money amount={total} className="text-lg font-bold" />
        </dd>
      </div>
    </dl>
  );
}
