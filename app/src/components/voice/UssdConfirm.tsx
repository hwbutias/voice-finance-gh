/** "Please confirm" before the phone goes through MTN's menu: nothing is dialled until Send. */
import { ShieldCheck } from "lucide-react";
import { formatCedis } from "../../../../src/money.js";
import type { Strings } from "../../i18n";
import type { UssdHandoff } from "../../voice/ussd";
import { ICON } from "../icon";

export function UssdConfirm({ handoff, t, onSend, onCancel }: { handoff: UssdHandoff; t: Strings; onSend: () => void; onCancel: () => void }) {
  const u = t.voice.ussd;
  const send = handoff.send;
  if (!send && handoff.bill) return <BillConfirm bill={handoff.bill} t={t} onSend={onSend} onCancel={onCancel} />;
  if (!send && handoff.airtime) return <AirtimeConfirm airtime={handoff.airtime} t={t} onSend={onSend} onCancel={onCancel} />;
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
          className="min-h-12 rounded-2xl bg-brand font-medium text-white focus-visible:outline-2 focus-visible:outline-accent dark:bg-accent dark:text-brand"
        >
          {u.confirm.send} {formatCedis(send.amount)}
        </button>
      </div>
    </section>
  );
}

/** A bill (typed, spoken or read from a photo): who, which number and how much, before the menu opens. */
function BillConfirm({ bill, t, onSend, onCancel }: { bill: NonNullable<UssdHandoff["bill"]>; t: Strings; onSend: () => void; onCancel: () => void }) {
  const u = t.voice.ussd;
  return (
    <section aria-label={u.confirm.title} data-testid="ussd-confirm" className="rounded-2xl border border-accent/40 bg-surface p-4">
      <h2 className="font-semibold">{u.confirm.title}</h2>
      <p className="mt-1 text-sm text-muted">{u.confirm.checkBill}</p>
      <dl className="mt-3 space-y-2 text-sm">
        <div className="flex justify-between gap-3">
          <dt className="text-muted">{u.biller}</dt>
          <dd className="font-medium">{bill.biller ?? u.theBill}</dd>
        </div>
        {bill.account && (
          <div className="flex justify-between gap-3">
            <dt className="text-muted">{u.account}</dt>
            <dd className="font-medium tabular-nums">{bill.account}</dd>
          </div>
        )}
        {bill.amount !== null && (
          <div className="flex justify-between gap-3">
            <dt className="text-muted">{u.amount}</dt>
            <dd className="money text-lg font-semibold">{formatCedis(bill.amount)}</dd>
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
          className="min-h-12 rounded-2xl bg-brand font-medium text-white focus-visible:outline-2 focus-visible:outline-accent dark:bg-accent dark:text-brand"
        >
          {u.confirm.pay}
          {bill.amount !== null ? ` ${formatCedis(bill.amount)}` : ""}
        </button>
      </div>
    </section>
  );
}

/** Airtime with MoMo: how much, and for which number, before the menu opens. */
function AirtimeConfirm({ airtime, t, onSend, onCancel }: { airtime: NonNullable<UssdHandoff["airtime"]>; t: Strings; onSend: () => void; onCancel: () => void }) {
  const u = t.voice.ussd;
  const n = airtime.national;
  return (
    <section aria-label={u.confirm.title} data-testid="ussd-confirm" className="rounded-2xl border border-accent/40 bg-surface p-4">
      <h2 className="font-semibold">{u.confirm.title}</h2>
      <dl className="mt-3 space-y-2 text-sm">
        <div className="flex justify-between gap-3">
          <dt className="text-muted">{u.airtimeFor}</dt>
          <dd className="font-medium tabular-nums">{n ? `${n.slice(0, 3)} ${n.slice(3, 6)} ${n.slice(6)}` : u.ownNumber}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-muted">{u.amount}</dt>
          <dd className="money text-lg font-semibold">{formatCedis(airtime.amount)}</dd>
        </div>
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
          className="min-h-12 rounded-2xl bg-brand font-medium text-white focus-visible:outline-2 focus-visible:outline-accent dark:bg-accent dark:text-brand"
        >
          {u.confirm.buy} {formatCedis(airtime.amount)}
        </button>
      </div>
    </section>
  );
}
