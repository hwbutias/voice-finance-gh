import { BadgeCheck, PiggyBank, TriangleAlert } from "lucide-react";
import { formatCedis } from "../../../../src/money.js";
import type { Prepared } from "../../voice/session";
import type { Strings } from "../../i18n";
import { ICON } from "../icon";
import { Money } from "../Money";

type Props = {
  prepared: Prepared;
  changed: boolean;
  t: Strings;
  onConfirm: () => void;
  onChangeAmount: () => void;
  /** Pay from the cheaper account the card suggests (ROUTE-001). */
  onUseCheaper: () => void;
  onCancel: () => void;
};

/** Spec §4.3: financial facts first, no decoration. */
export function ConfirmCard({ prepared, changed, t, onConfirm, onChangeAmount, onUseCheaper, onCancel }: Props) {
  const r = t.voice.route;
  const { route, cheaper } = prepared;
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
    <section aria-labelledby="confirm-title" className="rounded-[20px] border border-line bg-surface p-5">
      <h2 id="confirm-title" className="text-lg font-semibold">
        {t.voice.confirmTitle}
      </h2>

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
            <Money amount={prepared.total} className="text-lg font-bold" />
          </dd>
        </div>
      </dl>

      <button
        type="button"
        onClick={onConfirm}
        className="mt-4 min-h-12 w-full rounded-2xl bg-brand dark:bg-accent text-base font-medium text-hero-text dark:text-[#171C46] hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        {t.voice.confirmAndAuthorise}
      </button>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <button type="button" onClick={onChangeAmount} className="min-h-12 rounded-2xl border border-line text-sm font-medium hover:border-ink">
          {t.voice.changeAmount}
        </button>
        <button type="button" onClick={onCancel} className="min-h-12 rounded-2xl border border-line text-sm font-medium hover:border-error hover:text-error">
          {t.voice.cancel}
        </button>
      </div>
    </section>
  );
}
