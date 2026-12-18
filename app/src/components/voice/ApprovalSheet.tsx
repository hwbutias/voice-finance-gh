import { ShieldCheck, Smartphone } from "lucide-react";
import { formatCedis } from "../../../../src/money.js";
import type { Prepared } from "../../voice/session";
import type { Strings } from "../../i18n";
import { ICON } from "../icon";

type Props = {
  providerName: string;
  prepared: Prepared;
  t: Strings;
  onApprove: () => void;
  onDecline: () => void;
  /** The provider's real prompt (sandbox or live): the user approves on their phone; we only check. */
  real?: { instructions: string; waiting: boolean; onCancel: () => void };
};

/**
 * The provider-controlled approval handoff. There is deliberately NO PIN field:
 * the real PIN prompt belongs to the provider (STK push / USSD / banking app).
 * For simulated providers, two buttons stand in for what the user does on that prompt.
 * For a real provider, the user approves on their phone and taps "I've approved it".
 */
export function ApprovalSheet({ providerName, prepared, t, onApprove, onDecline, real }: Props) {
  return (
    <div className="absolute inset-0 z-20 flex items-end bg-black/40" role="dialog" aria-modal="true" aria-labelledby="approval-title">
      <div className="w-full rounded-t-[24px] bg-surface p-5 pb-[max(env(safe-area-inset-bottom),20px)]">
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-line" aria-hidden="true" />
        <div className="flex items-center justify-between">
          <h2 id="approval-title" className="text-lg font-semibold">
            {t.voice.approvalTitle}
          </h2>
          <span className="rounded-full border border-warning/40 px-2 py-0.5 text-[0.6875rem] font-semibold text-warning uppercase">
            {t.demoMode}
          </span>
        </div>

        <div className={`mt-4 rounded-2xl border bg-canvas p-4 ${real ? "border-line" : "border-dashed border-line"}`}>
          <p className="text-xs font-medium text-muted">{real ? t.voice.approvalOnPhone : t.voice.approvalDemo}</p>
          <div className="mt-2 flex gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-brand text-hero-text">
              <Smartphone {...ICON} size={18} />
            </span>
            <div className="text-sm">
              <p>{t.voice.approvalBody(providerName, formatCedis(prepared.total), prepared.recipientName)}</p>
              {real?.instructions && <p className="mt-2 text-muted">{real.instructions}</p>}
            </div>
          </div>
        </div>

        {real?.waiting && (
          <p role="status" className="mt-3 rounded-xl bg-warning/10 px-3 py-2 text-sm text-warning">
            {t.voice.notApprovedYet}
          </p>
        )}

        <p className="mt-4 flex items-start gap-2 text-sm text-success">
          <ShieldCheck {...ICON} size={18} className="mt-0.5 shrink-0" />
          {t.voice.neverShared}
        </p>

        <div className="mt-5 grid grid-cols-2 gap-2">
          <button type="button" onClick={real ? real.onCancel : onDecline} className="min-h-12 rounded-2xl border border-line text-base font-medium hover:border-error hover:text-error">
            {real ? t.voice.cancelPayment : t.voice.simulateDecline}
          </button>
          <button type="button" onClick={onApprove} className="min-h-12 rounded-2xl bg-brand dark:bg-accent text-base font-medium text-hero-text dark:text-[#171C46] hover:opacity-90">
            {real ? t.voice.checkApproved : t.voice.simulateApprove}
          </button>
        </div>
      </div>
    </div>
  );
}
