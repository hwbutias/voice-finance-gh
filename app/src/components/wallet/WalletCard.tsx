/**
 * The MoMo wallet on the Money tab, linked for free from the networks' own messages. Linked: each
 * network's balance with the time of the message it came from, and the latest movements. Not
 * linked: on Android, a switch to read MoMo messages (asks the phone's permission); on the web,
 * paste one in the chat. The balance is only ever the network's own figure.
 *
 * Linking starts with the wallet's number: the network comes from the SIM (Android) or is chosen;
 * the number they signed in with is already proven, another one gets a code by text.
 */
import { useEffect, useState } from "react";
import { Wallet } from "lucide-react";
import { formatCedis, pesewas } from "../../../../src/money.js";
import type { Strings } from "../../i18n";
import { canReadMomoSms, momoSmsStatus, nativeApi, startMomoSms, stopMomoSms } from "../../native/bridge";
import { MOMO_NETWORKS, networkName, type MomoNetwork } from "../../voice/ussd";
import { simCardsFrom, suggestedSim } from "../../wallet/sim";
import { importPhoneHistory, type WalletBackend, type WalletView } from "../../wallet/wallet";
import { ICON } from "../icon";

const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

const spaced = (n: string) => `${n.slice(0, 3)} ${n.slice(3, 6)} ${n.slice(6)}`;

export function WalletCard({ t, backend, hidden, onPaste, refreshKey, onLinked, onView, signInPhone = null, savedNetwork = null, onNetwork }: { t: Strings; backend: WalletBackend; hidden: boolean; onPaste: () => void; refreshKey?: unknown; onLinked?: () => void; onView?: (linked: boolean) => void; signInPhone?: string | null; savedNetwork?: MomoNetwork | null; onNetwork?: (n: MomoNetwork) => void }) {
  const w = t.wallet;
  const [view, setView] = useState<WalletView | null>(null);
  const [phone, setPhone] = useState(() => momoSmsStatus());
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const load = () =>
    void backend.get().then((v) => {
      setView(v);
      if (v) onView?.(v.linked);
    });
  useEffect(load, [backend, refreshKey]);
  const money = (n: number) => (hidden ? "GH₵ ••••" : formatCedis(pesewas(n)));
  // Linking the number: the SIM's network and number when the phone reports them.
  const sim = suggestedSim(simCardsFrom(nativeApi()));
  const [step, setStep] = useState<"none" | "number" | "code">("none");
  const [number, setNumber] = useState(() => sim?.number ?? signInPhone ?? "");
  const [network, setNetwork] = useState<MomoNetwork | null>(() => sim?.network ?? savedNetwork);
  const [code, setCode] = useState("");
  const [shownCode, setShownCode] = useState<string | null>(null);
  const linked = async (n: MomoNetwork | null) => {
    setStep("none");
    setCode("");
    setShownCode(null);
    if (n) onNetwork?.(n);
    // Then the balance and history: on Android, from the MoMo messages (asks permission).
    if (canReadMomoSms() && momoSmsStatus() !== "on") await link();
    load();
  };
  const submitNumber = async () => {
    if (!backend.link) return;
    setBusy(true);
    setNote(null);
    const r = await backend.link(number, network);
    setBusy(false);
    if ("error" in r) return setNote(w.linkErrors[r.error] ?? w.linkErrors.unreachable!);
    if (r.verified) return void linked(network);
    setShownCode(r.code ?? null);
    setStep("code");
  };
  const submitCode = async () => {
    if (!backend.verify) return;
    setBusy(true);
    setNote(null);
    const r = await backend.verify(code.trim());
    setBusy(false);
    if ("error" in r) return setNote(w.linkErrors[r.error] ?? w.linkErrors.unreachable!);
    void linked(network);
  };

  const link = async () => {
    setBusy(true);
    setNote(null);
    const started = await startMomoSms();
    if (started !== "on") {
      setBusy(false);
      setPhone(momoSmsStatus());
      return setNote(started === "no_permission" ? w.noPermission : w.unavailable);
    }
    setPhone("on");
    onLinked?.();
    await readAgain();
  };
  /** Reads the last 30 days on the phone and says plainly what was found. */
  const readAgain = async () => {
    setBusy(true);
    setNote(null);
    const past = await importPhoneHistory(backend);
    setBusy(false);
    if (past.status === "no_permission") setNote(w.historyDenied);
    else if (past.status === "unreachable") setNote(w.unreachable);
    else if (past.status === "ok") {
      if (past.found > 0 && past.added === 0) setNote(w.unreadable(past.found));
      else if (past.found === 0 && past.unlisted.length > 0) setNote(w.unlisted(past.unlisted.join(", ")));
      else if (past.found === 0 && past.withSecret > 0) setNote(w.onlySecret(past.withSecret));
      else if (past.found > 0) setNote(w.read(past.added));
    }
    load();
    onLinked?.();
  };
  const turnOff = async () => {
    stopMomoSms();
    setPhone(momoSmsStatus());
    if (await backend.unlink()) load();
  };

  if (view === null) return null;
  return (
    <section aria-label={w.title} data-testid="wallet-card" className="glass mx-5 mt-4 rounded-2xl p-4">
      <div className="flex items-center gap-2">
        <Wallet {...ICON} size={20} className="text-accent" />
        <h2 className="text-base font-semibold">{w.title}</h2>
      </div>
      {step !== "none" ? (
        <form
          className="mt-3 space-y-3"
          data-testid="wallet-link-form"
          onSubmit={(e) => {
            e.preventDefault();
            void (step === "number" ? submitNumber() : submitCode());
          }}
        >
          {step === "number" ? (
            <>
              <label className="block text-sm">
                <span className="text-muted">{w.numberLabel}</span>
                <input id="wallet-number" inputMode="tel" autoComplete="tel" value={number} onChange={(e) => setNumber(e.target.value)} className="mt-1 min-h-12 w-full rounded-xl border border-line bg-surface px-3 text-base tabular-nums" />
              </label>
              {sim ? (
                <p className="text-sm" data-testid="wallet-sim-network">{w.fromSim(networkName(sim.network, true))}</p>
              ) : (
                <fieldset>
                  <legend className="text-sm text-muted">{w.networkLabel}</legend>
                  <div className="mt-1 flex flex-wrap gap-2">
                    {MOMO_NETWORKS.map((n) => (
                      <button key={n} type="button" aria-pressed={network === n} onClick={() => setNetwork(n)} className={`min-h-11 rounded-full border px-4 text-sm font-medium ${network === n ? "border-accent bg-accent text-brand" : "border-line"}`}>
                        {networkName(n, true)}
                      </button>
                    ))}
                  </div>
                </fieldset>
              )}
              <p className="text-xs text-muted">{w.numberHint}</p>
            </>
          ) : (
            <>
              <p className="text-sm">{w.codeSent(spaced(number.replace(/\D/g, "").replace(/^233/, "0")))}</p>
              {shownCode && <p className="text-xs text-muted" data-testid="wallet-shown-code">{w.codeShown(shownCode)}</p>}
              <input id="wallet-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} aria-label={w.codeLabel} className="min-h-12 w-full rounded-xl border border-line bg-surface px-3 text-center text-xl tracking-[0.4em] tabular-nums" />
            </>
          )}
          <div className="flex gap-2">
            <button type="button" onClick={() => setStep("none")} className="min-h-12 flex-1 rounded-2xl border border-line font-medium">
              {w.cancel}
            </button>
            <button type="submit" disabled={busy || (step === "number" ? !network || number.replace(/\D/g, "").length < 9 : code.length !== 6)} data-testid="wallet-link-next" className="glow-button min-h-12 flex-1 rounded-2xl font-medium disabled:opacity-60">
              {busy ? w.linking : step === "number" ? w.next : w.verify}
            </button>
          </div>
        </form>
      ) : view.linked ? (
        <>
          {view.link?.verified && (
            <p className="mt-2 text-sm" data-testid="wallet-number">
              {view.link.network ? `${networkName(view.link.network, true)} · ` : ""}
              <span className="tabular-nums">{spaced(view.link.national)}</span> · <span className="text-success">{w.verified}</span>
            </p>
          )}
          {!view.link?.verified && (
            <button type="button" onClick={() => setStep("number")} data-testid="wallet-add-number" className="mt-2 text-sm font-medium text-accent underline underline-offset-2">
              {w.addNumber}
            </button>
          )}
          {view.networks.length === 0 && (
            <p className="mt-2 text-sm text-muted" data-testid={phone === "on" ? "wallet-waiting" : "wallet-no-messages"}>{canReadMomoSms() ? (phone === "on" ? w.waiting : w.needMessagesPhone) : w.needMessagesWeb}</p>
          )}
          {view.networks.length === 0 && !canReadMomoSms() && (
            <button type="button" onClick={onPaste} data-testid="wallet-paste" className="mt-2 min-h-11 rounded-full border border-line px-4 text-sm font-medium hover:border-accent">
              {w.paste}
            </button>
          )}
          {canReadMomoSms() && phone !== "on" && (
            <button type="button" disabled={busy} onClick={() => void link()} data-testid="wallet-link" className="mt-2 min-h-11 rounded-full border border-line px-4 text-sm font-medium hover:border-accent disabled:opacity-60">
              {busy ? w.linking : w.readMessages}
            </button>
          )}
          <ul className="mt-3 space-y-2">
            {view.networks.map((n) => (
              <li key={n.network} data-testid="wallet-balance">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="font-medium">{networkName(n.network, true)}</span>
                  <span className="font-display money text-2xl">{n.balance_minor === null ? "—" : money(n.balance_minor)}</span>
                </div>
                {n.as_of && <p className="text-xs text-muted">{w.asOf(when(n.as_of))}</p>}
              </li>
            ))}
          </ul>
          {view.recent.length > 0 && (
            <ul className="mt-3 space-y-1 border-t border-line pt-3 text-sm" data-testid="wallet-recent">
              {view.recent.slice(0, 3).map((r) => (
                <li key={r.id} className="flex justify-between gap-3">
                  <span className="truncate text-muted">{r.direction === "in" ? w.from(r.counterparty) : w.to(r.counterparty)}</span>
                  <span className={`money shrink-0 whitespace-nowrap ${r.direction === "in" ? "text-success" : ""}`}>{r.direction === "in" ? "+" : "−"}{money(r.amount_minor)}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-xs text-muted">{phone === "on" ? w.linkedPhone : w.linkedPasted}</p>
          <button type="button" onClick={() => void turnOff()} className="mt-2 min-h-11 text-sm font-medium text-muted underline underline-offset-2">
            {w.unlink}
          </button>
        </>
      ) : phone === "on" ? (
        // Turned on, but no MoMo message read yet (none in the last 30 days): say so, never look unlinked.
        <>
          <p className="mt-2 text-sm" data-testid="wallet-waiting">{w.waiting}</p>
          <button type="button" disabled={busy} onClick={() => void readAgain()} data-testid="wallet-read-again" className="mt-3 min-h-11 rounded-full border border-line px-4 text-sm font-medium hover:border-accent disabled:opacity-60">
            {busy ? w.linking : w.readAgain}
          </button>
          <br />
          <button type="button" onClick={() => void turnOff()} className="mt-2 min-h-11 text-sm font-medium text-muted underline underline-offset-2">
            {w.turnOff}
          </button>
        </>
      ) : (
        <>
          <p className="mt-2 text-sm text-muted">{canReadMomoSms() ? w.explainPhone : w.explainWeb}</p>
          <button type="button" disabled={busy} onClick={() => (backend.link ? setStep("number") : void link())} data-testid="wallet-start" className="glow-button mt-3 min-h-12 w-full rounded-2xl font-medium disabled:opacity-60">
            {busy ? w.linking : w.link}
          </button>
          {!canReadMomoSms() && (
            <button type="button" onClick={onPaste} data-testid="wallet-paste" className="mt-2 min-h-11 rounded-full border border-line px-4 text-sm font-medium hover:border-accent">
              {w.paste}
            </button>
          )}
          <p className="mt-2 text-xs text-muted">{w.privacy}</p>
        </>
      )}
      {note && <p role="status" className="mt-2 text-sm text-warning">{note}</p>}
    </section>
  );
}
