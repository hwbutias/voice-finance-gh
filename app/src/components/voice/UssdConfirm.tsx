/** "Please confirm" before the phone goes through MTN's menu: nothing is dialled until Send. */
import { ShieldCheck } from "lucide-react";
import { formatCedis } from "../../../../src/money.js";
import type { Strings } from "../../i18n";
import type { UssdHandoff } from "../../voice/ussd";
import { ICON } from "../icon";

export function UssdConfirm({ handoff, t, onSend, onCancel }: { handoff: UssdHandoff; t: Strings; onSend: () => void; onCancel: () => void }) {
  const u = t.voice.ussd;
  const send = handoff.send;
  if (!send) return null;
  const spaced = `${send.national.slice(0, 3)} ${send.national.slice(3, 6)} ${send.national.slice(6)}`;
  return (
    <section aria-label={u.confirm.title} data-testid="ussd-confirm" className="rounded-2xl border border-accent/40 bg-surface p-4">
      <h2 className="font-semibold">{u.confirm.title}</h2>
      <dl className="mt-3 space-y-2 text-sm">
        <div className="flex justify-between gap-3">
          <dt className="text-muted">{u.number}</dt>
          <dd className="font-medium tabular-nums">{spaced}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-muted">{u.amount}</dt>
          <dd className="money text-lg font-semibold">{formatCedis(send.amount)}</dd>
        </div>
        {send.reference && (
          <div className="flex justify-between gap-3">
            <dt className="text-muted">{u.reference}</dt>
            <dd className="font-medium">{send.reference}</dd>
          </div>
        )}
      </dl>
      <p className="mt-3 flex gap-2 text-xs text-muted">
        <ShieldCheck {...ICON} size={16} className="shrink-0 text-success" />
        {u.confirm.pinNote}
      </p>
      <div className="mt-4 grid grid-cols-2 gap-3">
        <button type="button" onClick={onCancel} className="min-h-12 rounded-2xl border border-line font-medium focus-visible:outline-2 focus-visible:outline-accent">
          {u.confirm.cancel}
        </button>
        <button
          type="button"
          onClick={onSend}
          className="min-h-12 rounded-2xl bg-brand font-medium text-white focus-visible:outline-2 focus-visible:outline-accent dark:bg-[linear-gradient(90deg,#1463f3,#853bff)]"
        >
          {u.confirm.send} {formatCedis(send.amount)}
        </button>
      </div>
    </section>
  );
}
