import { DemoBadge } from "../DemoBadge";
import { useEffect, useState, useSyncExternalStore } from "react";
import { CircleCheck, Clock } from "lucide-react";
import type { ActivityBackend } from "../../activity/store";
import type { Strings } from "../../i18n";
import { ICON } from "../icon";
import { ActivityRows } from "../RecentActivity";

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
};

/** The Activity tab: every payment, with filters, and a check on unfinished ones when it opens. */
export function ActivityScreen({ store, t, hidden, onOpen, openable, load, onRefresh }: Props) {
  const state = useSyncExternalStore(store.subscribe, store.getState);
  const [filter, setFilter] = useState<Filter>("all");
  const a = t.activity;

  useEffect(() => void (load ?? (() => store.load()))(), [store, load]);

  const items = state.items.filter((i) => filter === "all" || i.status === filter);

  return (
    <div className="flex h-full flex-col bg-canvas">
      <header className="flex items-center gap-2 px-5 pt-5 pb-2">
        <h1 className="flex-1 text-xl font-semibold">{a.title}</h1>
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

        <div className="mt-4 flex gap-2" role="group" aria-label={a.title}>
          {(["all", "pending", "failed"] as const).map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              onClick={() => setFilter(f)}
              className={`min-h-10 rounded-full border px-3 text-sm font-medium ${
                filter === f ? "border-brand bg-brand text-white dark:border-accent dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]" : "border-line bg-surface text-ink"
              }`}
            >
              {a.filters[f]}
            </button>
          ))}
        </div>

        {state.loaded && state.items.length === 0 ? (
          <p className="mt-6 text-center text-sm text-muted">{a.empty}</p>
        ) : (
          <ActivityRows items={items} hidden={hidden} t={t} openable={items.filter((i) => openable(i.id)).map((i) => i.id)} onOpen={onOpen} />
        )}
      </main>
    </div>
  );
}
