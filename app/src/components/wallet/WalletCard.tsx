/**
 * The MoMo wallet on the Money tab, linked for free from the networks' own messages. Linked: each
 * network's balance with the time of the message it came from, and the latest movements. Not
 * linked: on Android, a switch to read MoMo messages (asks the phone's permission); on the web,
 * paste one in the chat. The balance is only ever the network's own figure.
 */
import { useEffect, useState } from "react";
import { Wallet } from "lucide-react";
import { formatCedis, pesewas } from "../../../../src/money.js";
import type { Strings } from "../../i18n";
import { canReadMomoSms, momoSmsStatus, startMomoSms, stopMomoSms } from "../../native/bridge";
import { networkName } from "../../voice/ussd";
import { importPhoneHistory, type WalletBackend, type WalletView } from "../../wallet/wallet";
import { ICON } from "../icon";

const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function WalletCard({ t, backend, hidden, onPaste, refreshKey, onLinked, onView }: { t: Strings; backend: WalletBackend; hidden: boolean; onPaste: () => void; refreshKey?: unknown; onLinked?: () => void; onView?: (linked: boolean) => void }) {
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
      {view.linked ? (
        <>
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
          <button type="button" onClick={onPaste} className="ml-2 mt-3 min-h-11 rounded-full border border-line px-4 text-sm font-medium hover:border-accent">
            {w.paste}
          </button>
          <br />
          <button type="button" onClick={() => void turnOff()} className="mt-2 min-h-11 text-sm font-medium text-muted underline underline-offset-2">
            {w.turnOff}
          </button>
        </>
      ) : (
        <>
          <p className="mt-2 text-sm text-muted">{canReadMomoSms() ? w.explainPhone : w.explainWeb}</p>
          {canReadMomoSms() ? (
            <button type="button" disabled={busy} onClick={() => void link()} data-testid="wallet-link" className="glow-button mt-3 min-h-12 w-full rounded-2xl font-medium disabled:opacity-60">
              {busy ? w.linking : w.link}
            </button>
          ) : (
            <button type="button" onClick={onPaste} data-testid="wallet-paste" className="mt-3 min-h-11 rounded-full border border-line px-4 text-sm font-medium hover:border-accent">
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
