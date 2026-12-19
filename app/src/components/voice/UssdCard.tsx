/**
 * Do it in your own MTN menu: the details to type, MTN's steps, and a button that opens the phone's
 * dialer at the code. The app moves no money here and never sees the PIN (MTN's screen asks).
 */
import { useState } from "react";
import { Copy, Phone, ShieldCheck } from "lucide-react";
import { formatCedis } from "../../../../src/money.js";
import type { Strings } from "../../i18n";
import { onPhone, telLink, type UssdHandoff } from "../../voice/ussd";
import { ICON } from "../icon";

export function UssdCard({ handoff, t, autoOpened = false }: { handoff: UssdHandoff; t: Strings; autoOpened?: boolean }) {
  const u = t.voice.ussd;
  const [copied, setCopied] = useState(false);
  const send = handoff.purpose === "send" ? handoff.send : null;
  const spaced = send ? `${send.national.slice(0, 3)} ${send.national.slice(3, 6)} ${send.national.slice(6)}` : "";
  const copy = () => {
    if (!send) return;
    void navigator.clipboard?.writeText(send.national).then(
      () => setCopied(true),
      () => {},
    );
  };
  return (
    <section aria-label={u.titles[handoff.purpose]} data-testid="ussd-card" className="rounded-2xl border border-line bg-surface p-4">
      <h2 className="font-semibold">{u.titles[handoff.purpose]}</h2>
      {autoOpened && (
        <p role="status" className="mt-2 rounded-xl bg-success/10 p-2 text-sm text-success">
          {u.opening(handoff.code)} {send ? u.copiedNumber : ""}
        </p>
      )}
      {!onPhone() && (
        <p data-testid="ussd-computer" className="mt-2 rounded-xl border border-warning/40 p-2 text-sm">
          {u.computer}
        </p>
      )}
      {send && (
        <dl className="mt-3 space-y-2 text-sm">
          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted">{u.number}</dt>
            <dd className="flex items-center gap-2 font-medium tabular-nums">
              {spaced}
              <button type="button" onClick={copy} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-line px-2 text-xs">
                <Copy {...ICON} size={14} />
                {copied ? u.copied : u.copy}
              </button>
            </dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-muted">{u.amount}</dt>
            <dd className="font-medium tabular-nums">{formatCedis(send.amount)}</dd>
          </div>
          {send.reference && (
            <div className="flex justify-between gap-3">
              <dt className="text-muted">{u.reference}</dt>
              <dd className="font-medium">{send.reference}</dd>
            </div>
          )}
        </dl>
      )}
      {send ? (
        <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm">
          {u.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      ) : (
        <p className="mt-2 text-sm">{u.follow}</p>
      )}
      <a
        href={telLink(handoff.code)}
        className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-brand px-4 font-medium text-white focus-visible:outline-2 focus-visible:outline-accent dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]"
      >
        <Phone {...ICON} size={18} />
        {u.open(handoff.code)}
      </a>
      <p className="mt-3 flex gap-2 text-xs text-muted">
        <ShieldCheck {...ICON} size={16} className="shrink-0 text-success" />
        {u.pin}
      </p>
      <p className="mt-1 text-xs text-muted">{u.iphone(handoff.code)}</p>
      {send && <p className="mt-1 text-xs text-muted">{u.notHere}</p>}
      <p className="mt-1 text-xs text-muted">{u.mtnOnly}</p>
    </section>
  );
}
