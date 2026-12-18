import { useState, useSyncExternalStore, type FormEvent } from "react";
import { ArrowLeft, Clock, Send, Trash2, WifiOff } from "lucide-react";
import { formatCedis } from "../../../../src/money.js";
import { formatPhone, normalizeGhanaPhone } from "../../../../src/phone.js";
import type { AccountItem } from "../../accounts/store";
import type { Strings } from "../../i18n";
import type { DraftError, DraftStore, PaymentDraft } from "../../offline/drafts";
import type { RecipientBook } from "../../recipients/book";
import { ICON } from "../icon";

type Props = {
  t: Strings;
  drafts: DraftStore;
  recipients: RecipientBook;
  accounts: readonly AccountItem[];
  online: boolean;
  /** Why the screen opened: the user tried something that needs a connection. */
  blocked: boolean;
  onBack: () => void;
  /** Online only: open the assistant with this draft, for the usual checks and confirmation. */
  onSend: (draft: PaymentDraft) => void;
};

/** "055 880 0487" */
export const shownNumber = (national: string) => {
  const p = normalizeGhanaPhone(national);
  return p.ok ? formatPhone(p.phone) : national;
};

const field = "min-h-12 w-full rounded-xl border border-line bg-surface px-3 text-base focus-visible:outline-2 focus-visible:outline-accent";

/**
 * Phase 5: payments to send later. Prepared on this device (online or not) and
 * sent only when online, through the assistant's usual steps.
 */
export function DraftsScreen({ t, drafts, recipients, accounts, online, blocked, onBack, onSend }: Props) {
  const o = t.offline;
  const list = useSyncExternalStore(drafts.subscribe, drafts.getState);
  const saved = recipients.saved();
  const usable = accounts.filter((a) => a.status === "connected");
  const [who, setWho] = useState<string>(saved[0]?.id ?? "number");
  const [phone, setPhone] = useState("");
  const [amount, setAmount] = useState("");
  const [from, setFrom] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<DraftError | null>(null);
  const [added, setAdded] = useState(false);

  const add = (e: FormEvent) => {
    e.preventDefault();
    const person = saved.find((r) => r.id === who);
    const result = drafts.add({
      phone: person ? person.phoneE164 : phone,
      label: person ? (person.nickname ?? person.registeredName) : null,
      amount,
      sourceAccountId: from || null,
      note,
    });
    if (!result.ok) return setError(result.error);
    setError(null);
    setAdded(true);
    setPhone("");
    setAmount("");
    setNote("");
  };
  const accountName = (id: string | null) => (id ? (accounts.find((a) => a.id === id)?.name ?? o.accountGone) : o.chooseLater);

  return (
    <div className="flex h-full flex-col bg-canvas">
      <header className="flex items-center gap-2 px-3 pt-3 pb-2">
        <button type="button" onClick={onBack} aria-label={t.accounts.back} className="grid size-12 place-items-center rounded-full hover:bg-line/60 focus-visible:outline-2 focus-visible:outline-accent">
          <ArrowLeft {...ICON} size={22} />
        </button>
        <h1 className="flex-1 text-base font-semibold">{o.title}</h1>
      </header>
      <main className="flex-1 overflow-y-auto px-5 pb-8">
        {blocked && !online && (
          <p role="alert" className="mb-3 flex items-start gap-2 rounded-2xl border border-warning/40 bg-warning/5 p-3 text-sm">
            <WifiOff {...ICON} size={18} className="mt-0.5 shrink-0 text-warning" />
            {o.needsConnection}
          </p>
        )}
        <p className="text-sm text-muted">{o.explain}</p>

        <form onSubmit={add} className="mt-4 space-y-3 rounded-2xl glass p-4" aria-labelledby="new-draft">
          <h2 id="new-draft" className="font-semibold">
            {o.newTitle}
          </h2>
          <div>
            <label htmlFor="draft-who" className="text-sm font-medium">
              {o.who}
            </label>
            <select id="draft-who" className={field} value={who} onChange={(e) => setWho(e.target.value)}>
              {saved.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.nickname ? `${r.nickname} (${r.registeredName})` : r.registeredName} · {shownNumber(r.national)}
                </option>
              ))}
              <option value="number">{o.anotherNumber}</option>
            </select>
          </div>
          {who === "number" && (
            <div>
              <label htmlFor="draft-phone" className="text-sm font-medium">
                {o.phone}
              </label>
              <input id="draft-phone" className={field} inputMode="tel" autoComplete="off" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="055 123 4567" />
            </div>
          )}
          <div>
            <label htmlFor="draft-amount" className="text-sm font-medium">
              {o.amount}
            </label>
            <input id="draft-amount" className={field} inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="20.00" />
          </div>
          <div>
            <label htmlFor="draft-from" className="text-sm font-medium">
              {o.from}
            </label>
            <select id="draft-from" className={field} value={from} onChange={(e) => setFrom(e.target.value)}>
              <option value="">{o.chooseLater}</option>
              {usable.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="draft-note" className="text-sm font-medium">
              {o.note}
            </label>
            <input id="draft-note" className={field} maxLength={140} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          {error && (
            <p role="alert" className="text-sm text-error">
              {o.errors[error]}
            </p>
          )}
          {added && !error && (
            <p role="status" className="text-sm text-success">
              {o.saved}
            </p>
          )}
          <button type="submit" className="min-h-12 w-full rounded-xl bg-brand px-4 font-semibold text-white focus-visible:outline-2 focus-visible:outline-accent dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]">
            {o.save}
          </button>
          <p className="text-xs text-muted">{o.nothingSent}</p>
        </form>

        <h2 className="mt-6 font-semibold">{o.listTitle(list.length)}</h2>
        {list.length === 0 && <p className="mt-2 text-sm text-muted">{o.empty}</p>}
        <ul className="mt-2 space-y-2" aria-label={o.title}>
          {list.map((d) => (
            <li key={d.id} className="rounded-2xl glass p-4">
              <div className="flex items-start gap-3">
                <Clock {...ICON} size={20} className="mt-0.5 shrink-0 text-muted" />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">
                    {formatCedis(d.amountMinor)} → {d.label ?? shownNumber(d.national)}
                  </p>
                  <p className="text-sm text-muted">
                    {d.label ? `${shownNumber(d.national)} · ` : ""}
                    {o.fromLine(accountName(d.sourceAccountId))}
                  </p>
                  {d.note && <p className="text-sm text-muted">“{d.note}”</p>}
                  <p className="mt-1 text-xs text-muted">{o.notSent}</p>
                </div>
              </div>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  disabled={!online}
                  onClick={() => onSend(d)}
                  className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-brand px-3 text-sm font-semibold text-white disabled:opacity-50 dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]"
                >
                  <Send {...ICON} size={16} /> {online ? o.review : o.waitForConnection}
                </button>
                <button type="button" onClick={() => drafts.remove(d.id)} aria-label={o.remove} className="grid min-h-11 min-w-11 place-items-center rounded-xl border border-line">
                  <Trash2 {...ICON} size={18} />
                </button>
              </div>
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}

/** Shown at the top of the app: offline, or back online with payments waiting. */
export function ConnectivityBanner({ t, online, waiting, onOpen }: { t: Strings; online: boolean; waiting: number; onOpen: () => void }) {
  const o = t.offline;
  if (online && waiting === 0) return null;
  return (
    <div role="status" className={`flex items-center gap-3 px-4 py-2.5 text-sm ${online ? "bg-brand text-white dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]" : "bg-warning text-white dark:text-[#171C46]"}`}>
      {online ? <Clock {...ICON} size={18} className="shrink-0" /> : <WifiOff {...ICON} size={18} className="shrink-0" />}
      <p className="min-w-0 flex-1">{online ? o.backOnline(waiting) : o.offlineBanner}</p>
      <button type="button" onClick={onOpen} className="min-h-10 shrink-0 rounded-full bg-white/20 px-3 font-semibold underline-offset-2 hover:underline">
        {online ? o.reviewShort : o.prepare}
      </button>
    </div>
  );
}
