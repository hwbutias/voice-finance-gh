import { LIVE } from "../../live";
import { useState, useSyncExternalStore } from "react";
import { ArrowLeft, Star, Trash2 } from "lucide-react";
import { maskPhone, normalizeGhanaPhone } from "../../../../src/phone.js";
import { bankNamed, maskAccount } from "../../../../src/banks.js";
import { maskedOf, MAX_NICKNAME, type RecipientBook, type SaveError } from "../../recipients/book";
import type { Strings } from "../../i18n";
import { ICON } from "../icon";

type Props = {
  book: RecipientBook;
  t: Strings;
  /** The provider's registered name and network for a number, or null (REC-04). */
  verify: (phone: { e164: string; national: string }) => Promise<{ name: string; network: string } | null>;
  onBack: () => void;
};

const field = "min-h-12 w-full rounded-xl border border-line bg-surface px-3 text-base focus-visible:outline-2 focus-visible:outline-accent";
const small = "min-h-10 rounded-xl border border-line bg-surface px-3 text-sm font-medium hover:border-accent focus-visible:outline-2 focus-visible:outline-accent";

/** Saved, favourite and recent recipients (PRD REC-06, REC-09). Kept on this device. */
export function RecipientsScreen({ book, t, verify, onBack }: Props) {
  useSyncExternalStore(book.subscribe, book.getState);
  const r = t.recipients;
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const saved = book.saved();
  const banks = book.banks();
  const recent = book.recent().filter((x) => !book.isSaved(x.phoneE164));
  const problem = (e: SaveError) => r.errors[e];

  return (
    <div className="flex h-full flex-col bg-canvas">
      <header className="flex items-center gap-2 px-3 pt-3 pb-2">
        <button type="button" onClick={onBack} aria-label={t.accounts.back} className="grid size-12 place-items-center rounded-full hover:bg-line/60 focus-visible:outline-2 focus-visible:outline-accent">
          <ArrowLeft {...ICON} size={22} />
        </button>
        <h1 className="flex-1 text-base font-semibold">{r.title}</h1>
      </header>
      <main className="flex-1 space-y-5 overflow-y-auto px-5 pb-8">
        <p className="text-sm text-muted">{r.intro}</p>
        {notice && (
          <p role="status" className="rounded-xl border border-success/40 bg-success/10 p-3 text-sm text-success">
            {notice}
          </p>
        )}
        {error && (
          <p role="alert" className="rounded-xl border border-error/30 bg-error/5 p-3 text-sm text-error">
            {error}
          </p>
        )}

        <section aria-labelledby="saved-heading">
          <h2 id="saved-heading" className="mb-2 text-sm font-semibold">
            {r.saved}
          </h2>
          {saved.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-line p-4 text-sm text-muted">{r.noneSaved}</p>
          ) : (
            <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
              {saved.map((s) => (
                <SavedRow
                  key={s.id}
                  r={{ ...s, detail: `${maskedOf(s)} · ${s.network}` }}
                  t={t}
                  onRename={(nickname) => {
                    const done = book.update(s.id, { nickname });
                    setError(done.ok ? null : problem(done.error));
                    setNotice(done.ok ? r.renamed : null);
                    return done.ok;
                  }}
                  onFavourite={() => book.update(s.id, { favourite: !s.favourite })}
                  onRemove={() => {
                    book.remove(s.id);
                    setNotice(r.removed(s.nickname ?? s.registeredName));
                  }}
                />
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="banks-heading">
          <h2 id="banks-heading" className="mb-2 text-sm font-semibold">
            {r.banks}
          </h2>
          {banks.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-line p-4 text-sm text-muted">{r.noBanks}</p>
          ) : (
            <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
              {banks.map((b) => (
                <SavedRow
                  key={b.id}
                  r={{ ...b, detail: `${bankNamed(b.bankCode)?.name ?? b.bankCode} ${maskAccount(b.accountNumber)}` }}
                  t={t}
                  onRename={(nickname) => {
                    const done = book.updateBank(b.id, { nickname });
                    setError(done.ok ? null : problem(done.error));
                    setNotice(done.ok ? r.renamed : null);
                    return done.ok;
                  }}
                  onFavourite={() => book.updateBank(b.id, { favourite: !b.favourite })}
                  onRemove={() => {
                    book.removeBank(b.id);
                    setNotice(r.removed(b.nickname ?? b.registeredName));
                  }}
                />
              ))}
            </ul>
          )}
        </section>

        {recent.length > 0 && (
          <section aria-labelledby="recent-heading">
            <h2 id="recent-heading" className="mb-2 text-sm font-semibold">
              {r.recent}
            </h2>
            <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
              {recent.map((x) => (
                <li key={x.phoneE164} className="flex items-center justify-between gap-3 px-4 py-3">
                  <span>
                    <span className="block text-sm font-medium">{x.registeredName}</span>
                    <span className="money block text-xs text-muted">
                      {maskedOf(x)} · {x.network}
                    </span>
                  </span>
                  <button
                    type="button"
                    className={small}
                    aria-label={r.saveNamed(x.registeredName)}
                    onClick={() => {
                      const done = book.save(x);
                      setError(done.ok ? null : problem(done.error));
                      setNotice(done.ok ? r.added(x.registeredName) : null);
                    }}
                  >
                    {r.save}
                  </button>
                </li>
              ))}
            </ul>
            <button type="button" onClick={() => book.clearRecent()} className="mt-2 text-sm font-medium underline underline-offset-2">
              {r.clearRecent}
            </button>
          </section>
        )}

        <AddForm
          t={t}
          verify={verify}
          onSave={(input) => {
            const done = book.save(input);
            setError(done.ok ? null : problem(done.error));
            setNotice(done.ok ? r.added(input.nickname ?? input.registeredName) : null);
            return done.ok;
          }}
        />
      </main>
    </div>
  );
}

type Row = { id: string; nickname: string | null; registeredName: string; favourite: boolean; detail: string };

function SavedRow({ r: s, t, onRename, onFavourite, onRemove }: { r: Row; t: Strings; onRename: (nickname: string | null) => boolean; onFavourite: () => void; onRemove: () => void }) {
  const r = t.recipients;
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(s.nickname ?? "");
  const [confirming, setConfirming] = useState(false);
  const label = s.nickname ?? s.registeredName;
  return (
    <li className="px-4 py-3" aria-label={label}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-medium">{label}</p>
          <p className="money text-xs text-muted">
            {s.nickname ? `${s.registeredName} · ` : ""}
            {s.detail}
          </p>
        </div>
        <button
          type="button"
          onClick={onFavourite}
          aria-pressed={s.favourite}
          aria-label={s.favourite ? r.unfavourite(label) : r.favourite(label)}
          className="grid size-11 place-items-center rounded-full hover:bg-line/60 focus-visible:outline-2 focus-visible:outline-accent"
        >
          <Star {...ICON} size={20} className={s.favourite ? "fill-warning text-warning" : "text-muted"} />
        </button>
      </div>
      {editing ? (
        <form
          className="mt-2 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (onRename(name.trim() || null)) setEditing(false);
          }}
        >
          <label htmlFor={`nick-${s.id}`} className="sr-only">
            {r.nickname}
          </label>
          <input id={`nick-${s.id}`} value={name} maxLength={MAX_NICKNAME} onChange={(e) => setName(e.target.value)} placeholder={r.nicknameHint} className={field} />
          <button type="submit" className={small}>
            {r.save}
          </button>
        </form>
      ) : confirming ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="text-sm">{r.removeConfirm(label)}</span>
          <button type="button" className={small} onClick={onRemove}>
            {r.remove}
          </button>
          <button type="button" className={small} onClick={() => setConfirming(false)}>
            {r.keep}
          </button>
        </div>
      ) : (
        <div className="mt-2 flex gap-2">
          <button type="button" className={small} onClick={() => setEditing(true)}>
            {r.rename}
          </button>
          <button type="button" className={`${small} inline-flex items-center gap-1`} onClick={() => setConfirming(true)}>
            <Trash2 {...ICON} size={16} />
            {r.remove}
          </button>
        </div>
      )}
    </li>
  );
}

function AddForm({ t, verify, onSave }: { t: Strings; verify: Props["verify"]; onSave: (input: { phoneE164: string; national: string; registeredName: string; network: string; nickname: string | null; favourite: boolean }) => boolean }) {
  const r = t.recipients;
  const [number, setNumber] = useState("");
  const [nickname, setNickname] = useState("");
  const [favourite, setFavourite] = useState(false);
  const [found, setFound] = useState<{ e164: string; national: string; name: string; network: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const check = async () => {
    const phone = normalizeGhanaPhone(number);
    if (!phone.ok) return setProblem(r.badNumber);
    setBusy(true);
    const who = await verify(phone.phone);
    setBusy(false);
    if (!who) return setProblem(r.notFound);
    setProblem(null);
    setFound({ ...phone.phone, name: who.name, network: who.network });
  };

  return (
    <section aria-labelledby="add-heading" className="rounded-2xl border border-line bg-surface p-4">
      <h2 id="add-heading" className="text-sm font-semibold">
        {r.add}
      </h2>
      <form
        className="mt-3 space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!found) return void check();
          if (onSave({ phoneE164: found.e164, national: found.national, registeredName: found.name, network: found.network, nickname: nickname.trim() || null, favourite })) {
            setFound(null);
            setNumber("");
            setNickname("");
            setFavourite(false);
          }
        }}
      >
        <div>
          <label htmlFor="add-number" className="mb-1 block text-sm">
            {r.number}
          </label>
          <input
            id="add-number"
            inputMode="tel"
            autoComplete="off"
            value={number}
            onChange={(e) => {
              setNumber(e.target.value);
              setFound(null);
            }}
            aria-invalid={problem !== null}
            aria-describedby="add-number-help"
            className={field}
          />
          <p id="add-number-help" className={`mt-1 text-xs ${problem ? "text-error" : "text-muted"}`}>
            {problem ?? r.numberHelp}
          </p>
          {!found && !LIVE && (
            <button type="button" onClick={() => setNumber("024 999 8877")} className="mt-1 text-xs font-medium underline underline-offset-2">
              {r.tryDemo("024 999 8877")}
            </button>
          )}
        </div>
        {found && (
          <>
            <p role="status" className="rounded-xl border border-accent p-3 text-sm">
              {r.registered(found.name, maskPhone(found), found.network)}
            </p>
            <div>
              <label htmlFor="add-nickname" className="mb-1 block text-sm">
                {r.nickname}
              </label>
              <input id="add-nickname" value={nickname} maxLength={MAX_NICKNAME} onChange={(e) => setNickname(e.target.value)} placeholder={r.nicknameHint} className={field} />
            </div>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" checked={favourite} onChange={(e) => setFavourite(e.target.checked)} className="size-5" />
              {r.markFavourite}
            </label>
          </>
        )}
        <button type="submit" disabled={busy || number.trim() === ""} className="min-h-12 w-full rounded-xl bg-brand px-4 font-medium text-white disabled:opacity-50 dark:bg-accent dark:text-[#171C46]">
          {found ? r.saveRecipient : r.check}
        </button>
      </form>
    </section>
  );
}
