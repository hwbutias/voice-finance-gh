import { useState } from "react";
import { BellRing, ShieldCheck, Smartphone } from "lucide-react";
import type { ActivityBackend, ApprovalStep, PaymentView } from "../../activity/store";
import type { Strings } from "../../i18n";
import { ICON } from "../icon";

type Props = { store: ActivityBackend; payment: PaymentView; t: Strings };

/**
 * "Approve each time": a rule prepared this transfer (its provider has no standing approvals).
 * The user confirms the amount and fee here, approves on the provider's own prompt, then taps
 * "I've approved it". The server asks the provider, which refuses until they really approved.
 * The app never asks for a PIN.
 */
export function ApproveTransferPanel({ store, payment, t }: Props) {
  const a = t.activity.approve;
  const [instructions, setInstructions] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; tone: "info" | "error" } | null>(null);
  const [busy, setBusy] = useState(false);
  const asked = payment.status === "awaiting_authentication";

  const run = async (step: () => Promise<ApprovalStep>, after: (r: Extract<ApprovalStep, { ok: true }>) => void) => {
    setBusy(true);
    setMessage(null);
    const r = await step();
    setBusy(false);
    if (r.ok) return after(r);
    setInstructions(null);
    setMessage(r.error === "quote_expired" ? { text: a.requoted, tone: "info" } : { text: r.message, tone: "error" });
  };

  const primary =
    "flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-brand px-4 text-base font-medium text-hero-text hover:opacity-90 disabled:opacity-50 dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]";
  const secondary = "min-h-12 w-full rounded-2xl border border-line px-4 text-base font-medium hover:border-error hover:text-error disabled:opacity-50";

  return (
    <section aria-labelledby="approve-title" className="mt-3 rounded-2xl border border-warning/40 bg-warning/[0.06] p-4">
      <h2 id="approve-title" className="flex items-center gap-2 font-semibold">
        <BellRing {...ICON} size={18} className="text-warning" />
        {a.title}
      </h2>
      <p className="mt-1 text-sm">{a.body}</p>

      {instructions && (
        <div className="mt-3 rounded-xl border border-line bg-surface p-3">
          <p className="flex items-center gap-2 text-sm font-semibold">
            <Smartphone {...ICON} size={16} />
            {a.phoneTitle}
          </p>
          <p className="mt-1 text-sm">{instructions}</p>
        </div>
      )}
      {message && (
        <p role={message.tone === "error" ? "alert" : "status"} className={`mt-3 rounded-xl p-3 text-sm ${message.tone === "error" ? "bg-error/5 text-error" : "bg-surface"}`}>
          {message.text}
        </p>
      )}

      <div className="mt-3 grid gap-2">
        {instructions || asked ? (
          <>
            <button
              type="button"
              disabled={busy}
              className={primary}
              onClick={() => void run(() => store.submitTransfer(payment.id), (r) => r.waiting && setMessage({ text: a.notYet, tone: "info" }))}
            >
              {a.approved}
            </button>
            {!instructions && (
              <button type="button" disabled={busy} className={secondary} onClick={() => void run(() => store.confirmTransfer(payment.id), (r) => setInstructions(r.instructions ?? a.pin))}>
                {a.prompt}
              </button>
            )}
          </>
        ) : (
          <button type="button" disabled={busy} className={primary} onClick={() => void run(() => store.confirmTransfer(payment.id), (r) => setInstructions(r.instructions ?? a.pin))}>
            {a.confirm}
          </button>
        )}
        <button type="button" disabled={busy} className={secondary} onClick={() => void run(() => store.cancelTransfer(payment.id), () => setInstructions(null))}>
          {a.cancel}
        </button>
      </div>
      <p className="mt-3 flex items-start gap-1.5 text-xs text-muted">
        <ShieldCheck {...ICON} size={14} className="mt-0.5 shrink-0" />
        {a.pin}
      </p>
    </section>
  );
}
