import { LIVE } from "../../live";
import { DemoBadge } from "../DemoBadge";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { ArrowLeft, CircleAlert, CircleCheck, Landmark, Plus, Smartphone, Star } from "lucide-react";
import { ALL_DEMO_PROVIDERS } from "../../../../src/provider/demo-data.js";
import type { AccountItem, AccountsBackend, AccountsNotice } from "../../accounts/store";
import type { Strings } from "../../i18n";
import { ICON } from "../icon";

/** wallet: the free MoMo wallet link (from the networks' messages), shown in real mode. */
type Props = { store: AccountsBackend; t: Strings; onBack: () => void; wallet?: ReactNode };

const primary =
  "flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand px-4 font-medium text-white disabled:opacity-50 dark:bg-accent dark:text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const secondary =
  "flex min-h-11 items-center justify-center rounded-xl border border-line bg-surface px-3 text-sm font-medium text-ink hover:border-accent focus-visible:outline-2 focus-visible:outline-accent";
const input = "min-h-11 w-full rounded-xl border border-line bg-surface px-3 text-ink focus-visible:outline-2 focus-visible:outline-accent";

/** The demo number for a simulated provider, shown so the prototype can be tried. */
const demoNumber = (providerId: string) => ALL_DEMO_PROVIDERS.find((p) => p.providerId === providerId)?.accounts[0]?.number ?? null;

/** Your accounts (PRD ACC-001): add, name, default, reconnect, disconnect. */
export function AccountsScreen({ store, t, onBack, wallet }: Props) {
  const state = useSyncExternalStore(store.subscribe, store.getState);
  const [adding, setAdding] = useState(false);
  const a = t.accounts;

  useEffect(() => void store.load(), [store]);

  const noticeText = (n: AccountsNotice) =>
    n.kind === "disconnected" ? a.notice.disconnected(n.name, n.pausedRules) : a.notice[n.kind](n.name);

  return (
    <div className="relative flex h-full flex-col bg-canvas">
      <header className="flex items-center gap-2 px-3 pt-3 pb-2">
        <button
          type="button"
          onClick={onBack}
          aria-label={a.back}
          className="grid size-12 place-items-center rounded-full hover:bg-line/60 focus-visible:outline-2 focus-visible:outline-accent"
        >
          <ArrowLeft {...ICON} size={22} />
        </button>
        <h1 className="flex-1 text-[1.375rem] font-semibold">{a.title}</h1>
        <DemoBadge label={t.demoMode} className="mr-2" />
      </header>

      <main className="flex-1 overflow-y-auto px-5 pt-1 pb-8">
        {!LIVE && <p className="text-xs text-muted">{a.demo}</p>}

        {state.notice && (
          <p role="status" className="mt-3 flex items-start gap-2 rounded-xl border border-success/30 bg-success/5 p-3 text-sm text-success">
            <CircleCheck {...ICON} size={18} className="mt-0.5 shrink-0" />
            {noticeText(state.notice)}
          </p>
        )}
        {state.error && (
          <p role="alert" className="mt-3 flex items-start gap-2 rounded-xl border border-error/30 bg-error/5 p-3 text-sm text-error">
            <CircleAlert {...ICON} size={18} className="mt-0.5 shrink-0" />
            {state.error}
          </p>
        )}

        {state.pending ? (
          <PendingCard store={store} t={t} />
        ) : adding ? (
          <AddForm store={store} t={t} onCancel={() => setAdding(false)} onStarted={() => setAdding(false)} />
        ) : null}

        {!(LIVE && state.loaded && state.providers.length === 0) && <p className="mt-4 text-sm text-muted">{a.defaultHelp}</p>}
        <ul className="mt-3 flex flex-col gap-3">
          {state.accounts.map((account) => (
            <AccountCard key={account.id} account={account} store={store} t={t} />
          ))}
        </ul>

        {LIVE && state.loaded && state.providers.length === 0 && state.accounts.length === 0 && <div className="-mx-5 mt-2">{wallet}</div>}

        {!state.pending && !adding && !(LIVE && state.loaded && state.providers.length === 0) && (
          <button type="button" className={`${primary} mt-5 w-full`} onClick={() => setAdding(true)}>
            <Plus {...ICON} size={18} />
            {a.add}
          </button>
        )}
      </main>
    </div>
  );
}

function AccountCard({ account, store, t }: { account: AccountItem; store: AccountsBackend; t: Strings }) {
  const a = t.accounts;
  const [mode, setMode] = useState<"view" | "rename" | "disconnect">("view");
  const [name, setName] = useState(account.nickname ?? "");
  const Icon = account.kind === "bank" ? Landmark : Smartphone;
  const tone = account.status === "connected" ? "text-success" : account.status === "expired" ? "text-warning" : "text-muted";
  const dot = account.status === "connected" ? "bg-success" : account.status === "expired" ? "bg-warning" : "bg-muted";

  return (
    <li className={`rounded-2xl glass p-4 ${account.status === "revoked" ? "opacity-75" : ""}`} aria-label={account.name}>
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-brand/10 text-ink dark:bg-white/10">
          <Icon {...ICON} size={20} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 font-semibold">
            <span className="truncate">{account.name}</span>
            {account.isDefault && (
              <span className="flex shrink-0 items-center gap-1 rounded-full bg-accent/20 px-2 py-0.5 text-[0.6875rem] font-semibold text-ink">
                <Star {...ICON} size={11} />
                {a.defaultBadge}
              </span>
            )}
            {account.purpose === "business" && <span className="shrink-0 rounded-full border border-line px-2 py-0.5 text-[0.6875rem] font-semibold text-muted">{t.business.accounts.tag}</span>}
          </p>
          <p className="truncate text-sm text-muted">
            {account.providerName} · {account.masked}
          </p>
          <p className={`mt-1 flex items-center gap-1.5 text-xs ${tone}`}>
            <span className={`size-1.5 rounded-full ${dot}`} aria-hidden="true" />
            {a.status[account.status]}
          </p>
          {account.status === "expired" && <p className="mt-1 text-xs text-muted">{a.expiredHelp}</p>}
        </div>
      </div>

      {mode === "rename" ? (
        <form
          className="mt-3 flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void store.rename(account.id, name).then(() => setMode("view"));
          }}
        >
          <label className="text-sm font-medium" htmlFor={`name-${account.id}`}>
            {a.renameLabel(account.providerName)}
          </label>
          <input id={`name-${account.id}`} className={input} value={name} maxLength={30} placeholder={a.renamePlaceholder} onChange={(e) => setName(e.target.value)} autoFocus />
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={primary}>
              {a.save}
            </button>
            {account.nickname && (
              <button type="button" className={secondary} onClick={() => void store.rename(account.id, null).then(() => setMode("view"))}>
                {a.clearName}
              </button>
            )}
            <button type="button" className={secondary} onClick={() => setMode("view")}>
              {a.cancel}
            </button>
          </div>
        </form>
      ) : mode === "disconnect" ? (
        <div className="mt-3 rounded-xl border border-error/30 bg-error/5 p-3" role="alertdialog" aria-label={a.disconnect}>
          <p className="text-sm">{a.disconnectConfirm(account.name)}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className="min-h-11 rounded-xl bg-error px-4 font-medium text-white" onClick={() => void store.disconnect(account.id).then(() => setMode("view"))}>
              {a.disconnectYes}
            </button>
            <button type="button" className={secondary} onClick={() => setMode("view")}>
              {a.cancel}
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          {account.status === "connected" && !account.isDefault && (
            <button type="button" className={secondary} onClick={() => void store.makeDefault(account.id)}>
              {a.makeDefault}
            </button>
          )}
          {account.status !== "connected" && (
            <button type="button" className={secondary} onClick={() => void store.reconnect(account.id)}>
              {a.reconnect}
            </button>
          )}
          {account.status !== "revoked" && (
            <button
              type="button"
              className={secondary}
              onClick={() => {
                setName(account.nickname ?? "");
                setMode("rename");
              }}
            >
              {a.rename}
            </button>
          )}
          {account.status !== "revoked" && (
            <button type="button" className={`${secondary} text-error`} onClick={() => setMode("disconnect")}>
              {a.disconnect}
            </button>
          )}
        </div>
      )}
    </li>
  );
}

function AddForm({ store, t, onCancel, onStarted }: { store: AccountsBackend; t: Strings; onCancel: () => void; onStarted: () => void }) {
  const a = t.accounts;
  const { providers } = useSyncExternalStore(store.subscribe, store.getState);
  const [providerId, setProviderId] = useState(() => providers.find((p) => p.id === "eco-bank")?.id ?? providers[0]?.id ?? "");
  const [number, setNumber] = useState("");
  const provider = providers.find((p) => p.id === providerId);
  const demo = demoNumber(providerId);

  return (
    <form
      className="mt-4 flex flex-col gap-3 rounded-2xl glass p-4"
      aria-label={a.addTitle}
      onSubmit={(e) => {
        e.preventDefault();
        if (!number.trim()) return;
        void store.startLink(providerId, number).then(() => {
          if (store.getState().pending) onStarted();
        });
      }}
    >
      <h2 className="font-semibold">{a.addTitle}</h2>
      <label className="flex flex-col gap-1 text-sm font-medium">
        {a.chooseProvider}
        <select className={input} value={providerId} onChange={(e) => setProviderId(e.target.value)}>
          {providers.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        {a.numberLabel(provider?.kind ?? "mobile_money")}
        <input className={input} inputMode="numeric" autoComplete="off" value={number} onChange={(e) => setNumber(e.target.value)} maxLength={30} />
      </label>
      <p className="text-xs text-muted">{a.numberHint}</p>
      {demo && !LIVE && (
        <button type="button" className="self-start text-xs font-medium text-ink underline" onClick={() => setNumber(demo)}>
          {a.demoNumber(demo)}
        </button>
      )}
      <div className="flex gap-2">
        <button type="submit" className={`${primary} flex-1`} disabled={!number.trim()}>
          {a.continue}
        </button>
        <button type="button" className={secondary} onClick={onCancel}>
          {a.cancel}
        </button>
      </div>
    </form>
  );
}

function PendingCard({ store, t }: { store: AccountsBackend; t: Strings }) {
  const a = t.accounts;
  const { pending } = useSyncExternalStore(store.subscribe, store.getState);
  const [nickname, setNickname] = useState("");
  if (!pending) return null;

  return (
    <section className="mt-4 rounded-2xl glass p-4" aria-live="polite">
      {pending.status === "waiting" && (
        <>
          <h2 className="font-semibold">{a.waitingTitle}</h2>
          <p className="mt-1 text-sm">{a.waitingBody(pending.providerName, pending.masked)}</p>
          {pending.instructions && <p className="mt-2 text-xs text-muted">{pending.instructions}</p>}
          <div className="mt-3 flex gap-2">
            <button type="button" className={`${primary} flex-1`} onClick={() => void store.checkLink()}>
              {a.checkAgain}
            </button>
            <button type="button" className={secondary} onClick={() => store.cancelLink()}>
              {a.cancel}
            </button>
          </div>
        </>
      )}
      {pending.status === "approved" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void store.finishLink(pending.reconnects ? undefined : nickname);
          }}
        >
          <h2 className="flex items-center gap-2 font-semibold text-success">
            <CircleCheck {...ICON} size={18} />
            {pending.ownershipOnEachPayment ? a.checkedTitle : a.approvedTitle}
          </h2>
          <p className="mt-1 text-sm">{pending.ownershipOnEachPayment ? a.checkedBody(pending.providerName) : a.approvedBody(pending.providerName)}</p>
          {!pending.reconnects && (
            <label className="mt-3 flex flex-col gap-1 text-sm font-medium">
              {a.nicknameOptional}
              <input className={input} value={nickname} maxLength={30} placeholder={a.renamePlaceholder} onChange={(e) => setNickname(e.target.value)} />
            </label>
          )}
          <button type="submit" className={`${primary} mt-3 w-full`}>
            {pending.reconnects ? a.reconnect : a.finish}
          </button>
        </form>
      )}
      {pending.status === "declined" && (
        <>
          <h2 className="font-semibold text-error">{a.declinedTitle}</h2>
          <p className="mt-1 text-sm">{a.declinedBody}</p>
          <button type="button" className={`${secondary} mt-3`} onClick={() => store.cancelLink()}>
            {a.close}
          </button>
        </>
      )}
    </section>
  );
}
