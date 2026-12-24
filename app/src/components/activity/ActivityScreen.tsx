import { DemoBadge } from "../DemoBadge";
import type { WalletBackend, WalletEntry } from "../../wallet/wallet";
import { networkName } from "../../voice/ussd";
import { useEffect, useState, useSyncExternalStore } from "react";
import { CircleCheck, Clock } from "lucide-react";
import type { ActivityBackend } from "../../activity/store";
import type { Strings } from "../../i18n";
import { ICON } from "../icon";
import { ActivityRows } from "../RecentActivity";
import type { MenuActivityBackend, MenuRecord } from "../../activity/menu";
import { formatCedis, pesewas } from "../../../../src/money.js";

type Filter = "all" | "pending" | "failed";

type Props = {
  store: ActivityBackend;
  t: Strings;
  hidden: boolean;
  onOpen: (id: string) => void;
  /** Rows that have a details screen (demo: only the delayed transfer). */
  openable: (id: string) => boolean;
  /** How to load when the tab opens (low-data mode reuses a recent answer). Defaults to the store's. */
  load?: () => Promise<void>;
  /** Low-data mode: a button to fetch the history now. */
  onRefresh?: (() => void) | undefined;
  /** Real mode: payments made in the person's own network or bank menu. */
  menu?: MenuActivityBackend | undefined;
  /** Real mode, wallet linked: what the network's own MoMo messages showed. */
  wallet?: WalletBackend | undefined;
  hideAmounts?: boolean;
};

/** The Activity tab: every payment, with filters, and a check on unfinished ones when it opens. */
export function ActivityScreen({ store, t, hidden, onOpen, openable, load, onRefresh, menu, wallet }: Props) {
  const state = useSyncExternalStore(store.subscribe, store.getState);
  const [filter, setFilter] = useState<Filter>("all");
  const a = t.activity;

  useEffect(() => void (load ?? (() => store.load()))(), [store, load]);
  const [records, setRecords] = useState<MenuRecord[] | null>(null);
  useEffect(() => {
    if (!menu) return;
    let live = true;
    void menu.list().then((r) => live && setRecords(r ?? []));
    return () => {
      live = false;
    };
  }, [menu]);
  const [walletEntries, setWalletEntries] = useState<WalletEntry[]>([]);
  useEffect(() => {
    if (!wallet) return;
    let live = true;
    void wallet.get().then((v) => live && setWalletEntries(v?.recent ?? []));
    return () => {
      live = false;
    };
  }, [wallet]);
  const [query, setQuery] = useState("");
  // Search by who, network or bank, kind, reference or amount ("ama", "ECG", "telecel", "20").
  const q = query.trim().toLowerCase();
  const matches = (...parts: Array<string | null | undefined>) => q === "" || parts.some((p) => (p ?? "").toLowerCase().includes(q));
  const shownRecords = (records ?? [])
    .filter((r) => filter === "all" || (filter === "pending" ? r.status === "started" || r.status === "unknown" : r.status === "failed"))
    .filter((r) => matches(r.counterparty, r.provider, r.reference, r.code, t.activityMenu.kind[r.kind], r.amount_minor === null ? null : (r.amount_minor / 100).toFixed(2)));
  const answer = async (r: MenuRecord, status: "successful" | "failed") => {
    setRecords((list) => (list ?? []).map((x) => (x.id === r.id ? { ...x, status, status_by: "person" } : x)));
    await menu?.finish(r.id, status, "person");
  };

  // Messages are the network's record of money that already moved: shown under "All" only.
  const shownWallet = filter === "all" ? walletEntries.filter((r) => matches(r.counterparty, r.reference, r.txn_id, r.network ? networkName(r.network, true) : "MoMo", (r.amount_minor / 100).toFixed(2))) : [];
  const items = state.items.filter((i) => (filter === "all" || i.status === filter) && matches(i.title, i.subtitle, (Math.abs(i.amount) / 100).toFixed(2)));

  return (
    <div className="flex h-full flex-col bg-canvas">
      <header className="flex items-center gap-2 px-5 pt-5 pb-2">
        <h1 className="flex-1 text-[1.75rem] font-semibold">{a.title}</h1>
        {state.source === "demo" && (
          <DemoBadge label={t.demoMode} />
        )}
      </header>
      <main className="flex-1 overflow-y-auto px-5 pb-6">
        <p className="text-xs text-muted">{state.source === "demo" ? a.demo : a.live}</p>
        {onRefresh && (
          <p className="mt-2 flex flex-wrap items-center gap-x-2 text-xs text-muted">
            {t.lowData.reused}
            <button type="button" onClick={onRefresh} disabled={state.checking} className="min-h-11 font-medium text-brand underline underline-offset-2 disabled:opacity-50 dark:text-accent">
              {t.lowData.refresh}
            </button>
          </p>
        )}

        {state.checking && (
          <p role="status" className="mt-3 flex items-center gap-2 text-sm text-muted">
            <Clock {...ICON} size={16} />
            {a.checking}
          </p>
        )}
        {!state.checking && state.recovery && (
          <p role="status" className="mt-3 flex items-start gap-2 rounded-xl border border-line bg-surface p-3 text-sm">
            <CircleCheck {...ICON} size={18} className="mt-0.5 shrink-0 text-success" />
            {a.recovery(state.recovery.finished, state.recovery.stillWaiting, state.recovery.unreachable)}
          </p>
        )}
        {state.error && (
          <p role="alert" className="mt-3 rounded-xl border border-error/30 bg-error/5 p-3 text-sm text-error">
            {state.error}
          </p>
        )}

        <label htmlFor="activity-search" className="sr-only">
          {t.activityMenu.search}
        </label>
        <input
          id="activity-search"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t.activityMenu.search}
          className="mt-4 min-h-11 w-full rounded-xl border border-line bg-surface px-3 text-base focus-visible:outline-2 focus-visible:outline-accent"
        />
        <div className="mt-3 flex gap-2" role="group" aria-label={a.title}>
          {(["all", "pending", "failed"] as const).map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              onClick={() => setFilter(f)}
              className={`min-h-10 rounded-full border px-3 text-sm font-medium ${
                filter === f ? "border-brand bg-brand text-white dark:border-accent dark:bg-accent dark:text-brand" : "border-line bg-surface text-ink"
              }`}
            >
              {a.filters[f]}
            </button>
          ))}
        </div>

        {shownRecords.length > 0 && (
          <section className="mt-4" aria-label={t.activityMenu.title} data-testid="menu-activity">
            <h2 className="text-sm font-semibold">{t.activityMenu.title}</h2>
            <ul className="mt-2 space-y-2">
              {shownRecords.map((r) => (
                <li key={r.id} className="rounded-2xl border border-line bg-surface p-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-medium">{t.activityMenu.kind[r.kind]}{r.counterparty ? ` · ${r.counterparty}` : ""}</p>
                      <p className="text-xs text-muted">
                        {r.provider} · {r.code} · {new Date(r.created_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
                      </p>
                    </div>
                    {r.amount_minor !== null && <p className="shrink-0 font-semibold tabular-nums">{hidden ? "••••" : formatCedis(pesewas(r.amount_minor))}</p>}
                  </div>
                  <p className={`mt-1 text-sm ${r.status === "successful" ? "text-success" : r.status === "failed" ? "text-error" : "text-muted"}`}>
                    {t.activityMenu.status[r.status]}
                    {r.status_by ? ` · ${t.activityMenu.by[r.status_by]}` : ""}
                  </p>
                  {r.network_text && !hidden && <p className="mt-1 whitespace-pre-line text-xs text-muted">{r.network_text}</p>}
                  {r.status === "started" && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button type="button" onClick={() => void answer(r, "successful")} className="min-h-11 rounded-full border border-line px-4 text-sm font-medium hover:border-accent focus-visible:outline-2 focus-visible:outline-accent">
                        {t.activityMenu.yes}
                      </button>
                      <button type="button" onClick={() => void answer(r, "failed")} className="min-h-11 rounded-full border border-line px-4 text-sm font-medium hover:border-accent focus-visible:outline-2 focus-visible:outline-accent">
                        {t.activityMenu.no}
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        {shownWallet.length > 0 && (
          <section className="mt-4" aria-label={t.wallet.activityTitle} data-testid="wallet-activity">
            <h2 className="text-sm font-semibold">{t.wallet.activityTitle}</h2>
            <ul className="mt-2 space-y-2">
              {shownWallet.map((r) => (
                <li key={r.id} className="rounded-2xl border border-line bg-surface p-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-medium">{r.direction === "in" ? t.wallet.from(r.counterparty) : t.wallet.to(r.counterparty)}</p>
                      <p className="text-xs text-muted">
                        {r.network ? networkName(r.network, true) : "MoMo"} · {new Date(r.message_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
                        {r.txn_id ? ` · ${r.txn_id}` : ""}
                      </p>
                      {r.reference && <p className="text-xs text-muted">{r.reference}</p>}
                    </div>
                    <p className={`shrink-0 font-semibold tabular-nums ${r.direction === "in" ? "text-success" : ""}`}>{hidden ? "••••" : `${r.direction === "in" ? "+" : "−"}${formatCedis(pesewas(r.amount_minor))}`}</p>
                  </div>
                  <p className="mt-1 text-sm text-success">{t.wallet.confirmed}</p>
                </li>
              ))}
            </ul>
          </section>
        )}

        {state.loaded && state.items.length === 0 && ((records ?? []).length > 0 || walletEntries.length > 0) ? null : state.loaded && state.items.length === 0 ? (
          <p className="mt-6 text-center text-sm text-muted">{a.empty}</p>
        ) : (
          <ActivityRows items={items} hidden={hidden} t={t} openable={items.filter((i) => openable(i.id)).map((i) => i.id)} onOpen={onOpen} />
        )}
      </main>
    </div>
  );
}
