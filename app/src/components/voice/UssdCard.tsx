/**
 * Do it in your own MTN menu: the details to type, MTN's steps, and a button that opens the phone's
 * dialer at the code. The app moves no money here and never sees the PIN (MTN's screen asks).
 */
import { useState } from "react";
import { Copy, Phone, ShieldCheck } from "lucide-react";
import { formatCedis } from "../../../../src/money.js";
import type { Strings } from "../../i18n";
import {
  onAndroid,
  onPhone,
  telLink,
  type UssdHandoff,
} from "../../voice/ussd";
import { inNativeApp, nativeApi, type UssdUpdate } from "../../native/bridge";
import { ICON } from "../icon";

export function UssdCard({
  handoff,
  t,
  autoOpened = false,
  native = null,
}: {
  handoff: UssdHandoff;
  t: Strings;
  autoOpened?: boolean;
  native?: UssdUpdate | null;
}) {
  const u = t.voice.ussd;
  const app = inNativeApp();
  // The phone is doing it (Android app): no manual steps, the dialer button becomes a fallback.
  const auto =
    native !== null &&
    ["starting", "filling", "pin", "result", "opened"].includes(native.status);
  const [copied, setCopied] = useState(false);
  const send = handoff.purpose === "send" ? handoff.send : null;
  const spaced = send
    ? `${send.national.slice(0, 3)} ${send.national.slice(3, 6)} ${send.national.slice(6)}`
    : "";
  const copy = () => {
    if (!send) return;
    void navigator.clipboard?.writeText(send.national).then(
      () => setCopied(true),
      () => {},
    );
  };
  return (
    <section
      aria-label={u.titles[handoff.purpose]}
      data-testid="ussd-card"
      className="rounded-2xl border border-line bg-surface p-4"
    >
      <h2 className="font-semibold">{u.titles[handoff.purpose]}</h2>
      {autoOpened && (
        <p
          role="status"
          className="mt-2 rounded-xl bg-success/10 p-2 text-sm text-success"
        >
          {u.opening(handoff.code)} {send ? u.copiedNumber : ""}
        </p>
      )}
      {native && <NativeStatus update={native} handoff={handoff} t={t} />}
      {!app && !onPhone() && (
        <p
          data-testid="ussd-computer"
          className="mt-2 rounded-xl border border-warning/40 p-2 text-sm"
        >
          {u.computer}
        </p>
      )}
      {send && (
        <dl className="mt-3 space-y-2 text-sm">
          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted">{u.number}</dt>
            <dd className="flex items-center gap-2 font-medium tabular-nums">
              {spaced}
              {!auto && (
                <button
                  type="button"
                  onClick={copy}
                  className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-line px-2 text-xs"
                >
                  <Copy {...ICON} size={14} />
                  {copied ? u.copied : u.copy}
                </button>
              )}
            </dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-muted">{u.amount}</dt>
            <dd className="font-medium tabular-nums">
              {formatCedis(send.amount)}
            </dd>
          </div>
          {send.reference && (
            <div className="flex justify-between gap-3">
              <dt className="text-muted">{u.reference}</dt>
              <dd className="font-medium">{send.reference}</dd>
            </div>
          )}
        </dl>
      )}
      {auto ? null : send ? (
        <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm">
          {u.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      ) : (
        <p className="mt-2 text-sm">{u.follow}</p>
      )}
      {auto ? (
        <a
          href={telLink(handoff.code)}
          className="mt-3 inline-flex min-h-11 items-center gap-2 text-sm font-medium underline"
        >
          <Phone {...ICON} size={16} />
          {u.open(handoff.code)}
        </a>
      ) : (
        <a
          href={telLink(handoff.code)}
          className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-brand px-4 font-medium text-white focus-visible:outline-2 focus-visible:outline-accent dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]"
        >
          <Phone {...ICON} size={18} />
          {u.open(handoff.code)}
        </a>
      )}
      <p className="mt-3 flex gap-2 text-xs text-muted">
        <ShieldCheck {...ICON} size={16} className="shrink-0 text-success" />
        {u.pin}
      </p>
      {!app && (
        <p className="mt-1 text-xs text-muted">{u.iphone(handoff.code)}</p>
      )}
      {send && <p className="mt-1 text-xs text-muted">{u.notHere}</p>}
      {!app && onAndroid() && (
        <a
          data-testid="get-android-app"
          href="/download/voice-finance.apk"
          download
          className="mt-2 block text-xs font-medium text-brand underline dark:text-accent"
        >
          {u.native.getApp}
        </a>
      )}
      <p className="mt-1 text-xs text-muted">{u.mtnOnly}</p>
    </section>
  );
}

/** What the phone is doing with MTN's menu (inside the Android app). */
function NativeStatus({
  update,
  handoff,
  t,
}: {
  update: UssdUpdate;
  handoff: UssdHandoff;
  t: Strings;
}) {
  const n = t.voice.ussd.native;
  const box = "mt-2 rounded-xl p-2 text-sm";
  switch (update.status) {
    case "starting":
    case "filling":
      return (
        <p
          role="status"
          data-testid="ussd-native"
          className={`${box} bg-brand/10`}
        >
          {handoff.purpose === "airtime_balance"
            ? n.asking(handoff.code)
            : handoff.purpose === "send" || handoff.purpose === "balance"
              ? n.filling
              : t.voice.ussd.opening(handoff.code)}
        </p>
      );
    case "opened":
      return (
        <p
          role="status"
          data-testid="ussd-native"
          className={`${box} bg-success/10 text-success`}
        >
          {t.voice.ussd.opening(handoff.code)}
        </p>
      );
    case "pin":
    case "result":
      return (
        <div
          role="status"
          data-testid="ussd-native"
          className={`${box} bg-success/10`}
        >
          {update.status === "pin" && (
            <p className="font-medium text-success">{n.pin}</p>
          )}
          {update.text && (
            <>
              <p className="mt-1 text-xs text-muted">{n.result}</p>
              <p className="whitespace-pre-line">{update.text}</p>
            </>
          )}
        </div>
      );
    case "menus_off":
      return (
        <div
          role="status"
          data-testid="ussd-native"
          className={`${box} border border-warning/40`}
        >
          <p>{n.menusOff(handoff.code)}</p>
          <button
            type="button"
            onClick={() => nativeApi()?.openMenuSettings()}
            className="mt-2 min-h-11 rounded-xl border border-line px-3 font-medium"
          >
            {n.turnOn}
          </button>
        </div>
      );
    case "lost":
      return (
        <div
          role="status"
          data-testid="ussd-native"
          className={`${box} border border-warning/40`}
        >
          <p>{n.lost}</p>
          {update.text && (
            <p className="mt-1 whitespace-pre-line text-xs text-muted">
              {update.text}
            </p>
          )}
        </div>
      );
    case "handoff":
    case "carrier_error":
    case "pending_check_approvals":
    case "blocked":
      return (
        <div
          role="status"
          data-testid="ussd-native"
          data-outcome={update.status}
          className={`${box} border border-warning/40`}
        >
          <p className="font-medium">
            {update.status === "handoff"
              ? n.handoff
              : update.status === "carrier_error"
                ? n.carrierError
                : update.status === "blocked"
                  ? n.blocked
                  : n.pendingCheck}
          </p>
          {update.text && update.status !== "blocked" && (
            <p className="mt-1 whitespace-pre-line text-xs text-muted">
              {update.text}
            </p>
          )}
        </div>
      );
    case "no_permission":
      return (
        <p
          role="status"
          data-testid="ussd-native"
          className={`${box} border border-warning/40`}
        >
          {n.noPermission}
        </p>
      );
    case "failed":
      return (
        <p
          role="status"
          data-testid="ussd-native"
          className={`${box} border border-warning/40`}
        >
          {n.failed}
        </p>
      );
    default:
      return null;
  }
}
