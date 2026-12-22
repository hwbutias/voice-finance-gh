/**
 * Do it in your own MTN menu: the details to type, MTN's steps, and a button that opens the phone's
 * dialer at the code. The app moves no money here and never sees the PIN (MTN's screen asks).
 */
import { useState, type ReactNode } from "react";
import { Copy, Phone, ShieldCheck } from "lucide-react";
import { formatCedis } from "../../../../src/money.js";
import type { Strings } from "../../i18n";
import {
  onAndroid,
  onIphone,
  onPhone,
  telLink,
  networkName,
  stringsForNetwork,
  type UssdHandoff,
} from "../../voice/ussd";
import { inNativeApp, nativeApi, type UssdUpdate } from "../../native/bridge";
import { checklistFor } from "../../voice/guided";
import { amountForMenu } from "../../../../src/rails/adapters/android-ussd.js";
import type { ChecklistItem } from "../../../../src/rails/adapters/guided-handoff.js";
import { ICON } from "../icon";

const spacedPhone = (n: string) => `${n.slice(0, 3)} ${n.slice(3, 6)} ${n.slice(6)}`;

/** One of MTN's steps, in the app's language. */
function stepText(item: ChecklistItem, g: Strings["voice"]["ussd"]["guide"]): string {
  switch (item.kind) {
    case "choose":
      return g.choose(item.option);
    case "enter_phone":
      return item.again ? g.phoneAgain(spacedPhone(item.phone)) : g.phone(spacedPhone(item.phone));
    case "enter_amount":
      return g.amount(item.amount);
    case "enter_reference":
      return g.reference(item.reference);
    case "pin_on_network_screen":
      return g.pin;
    case "security_code_on_screen":
      return g.securityCode;
    case "wait_for_confirmation":
      return g.wait;
    case "dial":
    case "follow_menu":
      return "";
  }
}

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
  // Written for MTN; on Telecel or AT every line reads with that network's name and code.
  const u = stringsForNetwork(t.voice.ussd, handoff.network);
  const net = handoff.network ?? "mtn";
  const app = inNativeApp();
  // The phone is doing it (Android app): no manual steps, the dialer button becomes a fallback.
  const auto =
    native !== null &&
    ["starting", "filling", "pin", "result", "opened"].includes(native.status);
  const [copied, setCopied] = useState<string | null>(null);
  const send = handoff.purpose === "send" ? handoff.send : null;
  const spaced = send ? spacedPhone(send.national) : "";
  const copy = (field: string, value: string) => {
    void navigator.clipboard?.writeText(value).then(
      () => setCopied(field),
      () => {},
    );
  };
  const copyButton = (field: string, value: string) =>
    auto ? null : (
      <button
        type="button"
        onClick={() => copy(field, value)}
        aria-label={`${u.copy}: ${value}`}
        className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-line px-2 text-xs"
      >
        <Copy {...ICON} size={14} />
        {copied === field ? u.copied : u.copy}
      </button>
    );
  const checklist = checklistFor(handoff);
  if (handoff.purpose === "cash_out" || handoff.purpose === "cash_in") return <CashCard handoff={handoff} t={t} />;
  if (handoff.bank) return <BankCard handoff={handoff} bank={handoff.bank} t={t} copyButton={copyButton} />;
  const steps = handoff.purpose === "bill" ? u.billSteps[net] : null;
  const billSteps = steps ? steps(handoff.bill?.biller ?? u.theBill) : null;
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
              {copyButton("number", send.national)}
            </dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-muted">{u.amount}</dt>
            <dd className="flex items-center gap-2 font-medium tabular-nums">
              {formatCedis(send.amount)}
              {copyButton("amount", amountForMenu(send.amount / 100))}
            </dd>
          </div>
          {send.reference && (
            <div className="flex justify-between gap-3">
              <dt className="text-muted">{u.reference}</dt>
              <dd className="flex items-center gap-2 font-medium">
                {send.reference}
                {copyButton("reference", send.reference)}
              </dd>
            </div>
          )}
        </dl>
      )}
      {handoff.purpose === "airtime" && handoff.airtime && (
        <dl className="mt-3 space-y-2 text-sm" data-testid="ussd-airtime">
          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted">{u.airtimeFor}</dt>
            <dd className="flex items-center gap-2 font-medium tabular-nums">
              {handoff.airtime.national ?? u.ownNumber}
              {handoff.airtime.national && copyButton("number", handoff.airtime.national)}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted">{u.amount}</dt>
            <dd className="flex items-center gap-2 font-medium tabular-nums">
              {formatCedis(handoff.airtime.amount)}
              {copyButton("amount", amountForMenu(handoff.airtime.amount / 100))}
            </dd>
          </div>
        </dl>
      )}
      {handoff.purpose === "data" && (
        <p className="mt-3 text-sm" data-testid="ussd-bundle">
          {handoff.choice?.length ? (
            <>
              <span className="text-muted">{u.bundle}: </span>
              <span className="font-medium">{handoff.choice[0]}{handoff.choice.length > 2 ? ` · ${handoff.choice[2]}` : ""}</span>
              <span className="mt-1 block text-xs text-muted">{u.bundlePicked}</span>
            </>
          ) : (
            <span className="text-xs text-muted">{u.bundleTip}</span>
          )}
        </p>
      )}
      {handoff.purpose === "bill" && handoff.bill && (
        <dl className="mt-3 space-y-2 text-sm" data-testid="ussd-bill">
          {handoff.bill.biller && (
            <div className="flex justify-between gap-3">
              <dt className="text-muted">{u.biller}</dt>
              <dd className="font-medium">{handoff.bill.biller}</dd>
            </div>
          )}
          {handoff.bill.account && (
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted">{u.account}</dt>
              <dd className="flex items-center gap-2 font-medium tabular-nums">
                {handoff.bill.account}
                {copyButton("account", handoff.bill.account)}
              </dd>
            </div>
          )}
          {handoff.bill.amount !== null && (
            <div className="flex justify-between gap-3">
              <dt className="text-muted">{u.amount}</dt>
              <dd className="flex items-center gap-2 font-medium tabular-nums">
                {formatCedis(handoff.bill.amount)}
                {copyButton("amount", amountForMenu(handoff.bill.amount / 100))}
              </dd>
            </div>
          )}
        </dl>
      )}
      {handoff.purpose === "bill" && billSteps ? (
        <div className="mt-3 text-sm" data-testid="ussd-steps">
          <p className="text-muted">{u.guide.intro}</p>
          <ol className="mt-1 list-decimal space-y-1 pl-5">
            {billSteps.map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ol>
          {net === "telecel" && /\becg\b/i.test(handoff.bill?.biller ?? "") && <p className="mt-1 text-xs text-muted">{u.telecelEcg}</p>}
        </div>
      ) : auto ? null : checklist.length > 0 ? (
        <div className="mt-3 text-sm" data-testid="ussd-steps">
          <p className="text-muted">{u.guide.intro}</p>
          <ol className="mt-1 list-decimal space-y-1 pl-5">
            {checklist.map((item, i) => (
              <li key={i}>{stepText(item, u.guide)}</li>
            ))}
          </ol>
          {send && net === "mtn" && <p className="mt-1 text-xs text-muted">{u.guide.otherNetworks}</p>}
        </div>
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
          className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-brand px-4 font-medium text-white focus-visible:outline-2 focus-visible:outline-accent dark:bg-accent dark:text-brand"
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
      {!app && onIphone() && (
        <p data-testid="ussd-iphone-no-auto" className="mt-1 text-xs text-muted">
          {u.iphoneNoAuto}
        </p>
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
      {app && net !== "mtn" && <p className="mt-1 text-xs text-muted">{u.manualOnly(networkName(net, true))}</p>}
      <p className="mt-1 text-xs text-muted" data-testid="ussd-network-note">{t.voice.ussd.networkNote(networkName(net, true))}</p>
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
  const n = stringsForNetwork(t.voice.ussd.native, handoff.network);
  const box = "mt-2 rounded-xl p-2 text-sm";
  switch (update.status) {
    case "choose":
      return (
        <div role="status" data-testid="ussd-native" className={`${box} bg-brand/10`}>
          <p className="font-medium">{n.sayChoice}</p>
          {update.text && <p className="mt-1 whitespace-pre-line text-xs text-muted">{update.text}</p>}
        </div>
      );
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
            : handoff.purpose === "send" || handoff.purpose === "balance" || update.status === "filling"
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

/** The person's own bank's USSD menu: what to type, and the bank's code to dial. */
function BankCard({
  handoff,
  bank,
  t,
  copyButton,
}: {
  handoff: UssdHandoff;
  bank: NonNullable<UssdHandoff["bank"]>;
  t: Strings;
  copyButton: (field: string, value: string) => ReactNode;
}) {
  const u = t.voice.ussd;
  const transfer = bank.transfer;
  return (
    <section aria-label={u.titles[handoff.purpose]} data-testid="ussd-card" className="rounded-2xl border border-line bg-surface p-4">
      <h2 className="font-semibold">{u.titles[handoff.purpose]}</h2>
      {!inNativeApp() && !onPhone() && (
        <p data-testid="ussd-computer" className="mt-2 rounded-xl border border-warning/40 p-2 text-sm">
          {u.computer}
        </p>
      )}
      {transfer && (
        <dl className="mt-3 space-y-2 text-sm" data-testid="ussd-bank">
          <div className="flex justify-between gap-3">
            <dt className="text-muted">{u.toBank}</dt>
            <dd className="font-medium">{transfer.toBank}</dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted">{u.accountNumber}</dt>
            <dd className="flex items-center gap-2 font-medium tabular-nums">
              {transfer.account}
              {copyButton("account", transfer.account)}
            </dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-muted">{u.amount}</dt>
            <dd className="flex items-center gap-2 font-medium tabular-nums">
              {formatCedis(transfer.amount)}
              {copyButton("amount", amountForMenu(transfer.amount / 100))}
            </dd>
          </div>
        </dl>
      )}
      <p className="mt-2 text-sm">{transfer ? u.bankFollow(bank.name) : u.bankBalanceFollow(bank.name)}</p>
      <a
        href={telLink(handoff.code)}
        className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-brand px-4 font-medium text-white focus-visible:outline-2 focus-visible:outline-accent dark:bg-accent dark:text-brand"
      >
        <Phone {...ICON} size={18} />
        {u.open(handoff.code)}
      </a>
      <p className="mt-3 flex gap-2 text-xs text-muted">
        <ShieldCheck {...ICON} size={16} className="shrink-0 text-success" />
        {u.bankPin(bank.name)}
      </p>
      {u.bankSource[bank.source] && <p className="mt-1 text-xs text-muted" data-testid="ussd-bank-source">{u.bankSource[bank.source]}</p>}
      {!inNativeApp() && <p className="mt-1 text-xs text-muted">{u.iphone(handoff.code)}</p>}
    </section>
  );
}

/** Cash with an authorised agent of the person's own network: the safe way, no made-up menu steps. */
function CashCard({ handoff, t }: { handoff: UssdHandoff; t: Strings }) {
  const u = stringsForNetwork(t.voice.ussd, handoff.network);
  const out = handoff.purpose === "cash_out";
  const amount = handoff.cash?.amount ?? null;
  return (
    <section aria-label={u.titles[handoff.purpose]} data-testid="ussd-card" className="rounded-2xl border border-line bg-surface p-4">
      <h2 className="font-semibold">{u.titles[handoff.purpose]}</h2>
      {amount !== null && (
        <p className="mt-2 text-sm">
          <span className="text-muted">{u.amount}: </span>
          <span className="font-medium tabular-nums">{formatCedis(amount)}</span>
        </p>
      )}
      <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm" data-testid="cash-steps">
        {(out ? u.cashOutSteps : u.cashInSteps).map((step, i) => (
          <li key={i}>{step}</li>
        ))}
      </ol>
      {out && (
        <>
          <p className="mt-3 text-sm text-muted">{u.cashOutMenu}</p>
          <a
            href={telLink(handoff.code)}
            className="mt-2 inline-flex min-h-11 items-center gap-2 text-sm font-medium underline"
          >
            <Phone {...ICON} size={16} />
            {u.open(handoff.code)}
          </a>
        </>
      )}
      {out && handoff.network === "telecel" && <p className="mt-2 text-xs text-muted" data-testid="telecel-atm">{t.voice.ussd.telecelAtm}</p>}
      <p className="mt-3 flex gap-2 text-xs text-muted">
        <ShieldCheck {...ICON} size={16} className="shrink-0 text-success" />
        {u.noAgentList}
      </p>
    </section>
  );
}
