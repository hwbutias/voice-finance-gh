import { LIVE } from "../../live";
import { useEffect, useState, useSyncExternalStore } from "react";
import { ArrowDownLeft, ArrowUpRight, Info, Pencil, Users, X } from "lucide-react";
import { inRange, PAYMENT_METHODS, periodRange, PERIODS, summarizeBusiness, type BusinessEntry, type EntryKind, type Period, type SummaryGap } from "../../../../src/business.js";
import { formatCedis, type Pesewas } from "../../../../src/money.js";
import type { BusinessBackend } from "../../business/store";
import type { Language, Strings } from "../../i18n";
import type { SpeechInput } from "../../voice/speech";
import type { SpeechOutput } from "../../voice/voice-out";
import { ICON } from "../icon";
import { Money } from "../Money";
import { dayLabel } from "../../business/messages";
import { EntrySheet } from "./EntrySheet";
import { InvoiceSheet } from "./InvoiceSheet";
import { InvoicesTab } from "./InvoicesTab";
import { BusinessAsk } from "./BusinessAsk";
import { BusinessAccounts } from "./BusinessAccounts";
import type { AccountsBackend } from "../../accounts/store";
import type { RuleHandoff } from "../../voice/session";
import { ReportTab } from "./ReportTab";
import type { EntryPrefill } from "../../business/commands";
import type { ReportPeriod } from "../../../../src/business-reports.js";
import { NewInvoiceSheet } from "./NewInvoiceSheet";
import { StaffSheet } from "./StaffSheet";

type Props = {
  store: BusinessBackend;
  t: Strings;
  language: Language;
  onSwitchToPersonal: () => void;
  accounts: AccountsBackend;
  onSweep?: (rule: RuleHandoff) => void;
  /** The app's voice and, in Twi, the Twi microphone (Khaya); defaults: the browser's. */
  voice?: SpeechOutput;
  speech?: SpeechInput;
};


export function BusinessScreen({ store, t, language, onSwitchToPersonal, accounts, onSweep, voice, speech }: Props) {
  const { profile, entries, loaded, error, role, self, staff } = useSyncExternalStore(store.subscribe, store.getState);
  const isOwner = role === "owner";
  const [staffOpen, setStaffOpen] = useState(false);
  const names = new Map(staff.map((m) => [m.id, m.name]));
  if (self) names.set(self.id, self.name);
  const g = t.business;
  const [period, setPeriod] = useState<Period>("today");
  const [sheet, setSheet] = useState<EntryKind | null>(null);
  const [editing, setEditing] = useState(false);
  const [cancelling, setCancelling] = useState<BusinessEntry | null>(null);
  const [tab, setTab] = useState<"money" | "invoices" | "report">(() => {
    const asked = new URLSearchParams(window.location.search).get("tab");
    return asked === "invoices" || asked === "report" ? asked : "money";
  });
  const [prefill, setPrefill] = useState<EntryPrefill | null>(null);
  const [reportPeriod, setReportPeriod] = useState<ReportPeriod>("month");
  const [newInvoice, setNewInvoice] = useState(false);
  const [openInvoice, setOpenInvoice] = useState<string | null>(null);
  useEffect(() => void store.load(), [store]);

  const now = new Date();
  const range = periodRange(period, now);
  const summary = summarizeBusiness(entries, range, now);
  const shown = entries.filter((e) => inRange(e.occurredOn, range));

  const header = (
    <header className="bg-brand px-5 pt-4 pb-5 text-hero-text">
      <div className="flex items-center justify-between gap-2">
        <span className="rounded-full bg-accent px-2.5 py-1 text-xs font-semibold text-[#171C46]">{g.mode}</span>
        <button type="button" onClick={onSwitchToPersonal} className="min-h-9 rounded-full border border-white/30 px-3 text-sm font-medium">
          {g.switchToPersonal}
        </button>
      </div>
      {profile && (
        <div className="mt-3 flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-semibold">{profile.name}</h1>
            {profile.trade && <p className="text-sm text-hero-muted">{profile.trade}</p>}
            {self && <p className="mt-1 text-sm font-medium">{g.clerk.signedInAs(self.name, g.staff.roles[self.role])}</p>}
          </div>
          {isOwner && (
            <>
              <button type="button" onClick={() => setStaffOpen(true)} className="flex min-h-10 items-center gap-1.5 rounded-full border border-white/30 px-3 text-sm font-medium">
                <Users {...ICON} size={16} />
                {g.staff.open}
              </button>
              <button type="button" onClick={() => setEditing(true)} aria-label={g.edit} className="grid size-10 place-items-center rounded-full border border-white/30">
                <Pencil {...ICON} size={16} />
              </button>
            </>
          )}
        </div>
      )}
    </header>
  );

  if (!loaded) return <div className="flex h-full flex-col">{header}</div>;

  if (profile && !isOwner) {
    return (
      <div className="flex h-full flex-col">
        {header}
        <main className="flex-1 overflow-y-auto pb-6">
          <p className="mx-5 mt-4 text-sm text-muted">{g.clerk.intro}</p>
          <RecordButtons t={t} onRecord={(kind) => (setPrefill(null), setSheet(kind))} />
          <h2 className="mt-5 px-5 text-lg font-semibold">{g.clerk.yours}</h2>
          <RecordList entries={entries} t={t} names={names} empty={g.clerk.none} />
          <p className="mt-3 px-5 text-xs text-muted">{g.clerk.fixHint}</p>
          {error && !sheet && (
            <p role="alert" className="mx-5 mt-3 rounded-xl border border-error/30 bg-error/5 p-3 text-sm text-error">
              {error}
            </p>
          )}
        </main>
        {sheet && <EntrySheet key={sheet} store={store} t={t} kind={sheet} prefill={null} onClose={() => setSheet(null)} />}
      </div>
    );
  }

  if (!profile || editing) {
    return (
      <div className="flex h-full flex-col">
        {header}
        <ProfileForm store={store} t={t} initial={profile} onDone={() => setEditing(false)} />
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      {header}
      <main className="flex-1 overflow-y-auto pb-6">
        <BusinessAsk
          store={store}
          t={t}
          language={language}
          {...(voice ? { voice } : {})}
          {...(speech ? { speech } : {})}
          onAction={(action) => {
            if (action.kind === "report") {
              setReportPeriod(action.period);
              setTab("report");
              return;
            }
            setPrefill(action.prefill);
            setSheet(action.prefill.kind);
          }}
        />
        <div role="tablist" className="mx-5 mt-4 grid grid-cols-3 rounded-xl border border-line bg-surface p-1">
          {(["money", "invoices", "report"] as const).map((k) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={tab === k}
              onClick={() => setTab(k)}
              className={`min-h-10 rounded-lg px-1 text-sm leading-tight font-medium ${tab === k ? "bg-brand text-white dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]" : "text-ink"}`}
            >
              {g.tabs[k]}
            </button>
          ))}
        </div>
        {tab === "invoices" ? (
          <InvoicesTab store={store} t={t} onNew={() => setNewInvoice(true)} onOpen={setOpenInvoice} />
        ) : tab === "report" ? (
          <ReportTab store={store} t={t} language={language} {...(voice ? { voice } : {})} period={reportPeriod} onPeriod={setReportPeriod} />
        ) : (
        <>
        <div role="group" aria-label={g.periodsLabel} className="flex gap-2 px-5 pt-4">
          {PERIODS.map((p) => (
            <button
              key={p}
              type="button"
              aria-pressed={period === p}
              onClick={() => setPeriod(p)}
              className={`min-h-10 flex-1 rounded-full text-sm font-medium ${period === p ? "bg-brand text-white dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]" : "border border-line bg-surface text-ink"}`}
            >
              {g.periods[p]}
            </button>
          ))}
        </div>

        <section aria-label={g.net} className="mx-5 mt-4 rounded-2xl glass p-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-xs text-muted">{g.sales}</p>
              <Money amount={summary.sales} className="text-lg font-semibold text-success" />
              <p className="text-xs text-muted">{g.count(summary.salesCount)}</p>
            </div>
            <div>
              <p className="text-xs text-muted">{g.expenses}</p>
              <Money amount={summary.expenses} className="text-lg font-semibold" />
              <p className="text-xs text-muted">{g.count(summary.expensesCount)}</p>
            </div>
          </div>
          <div className="mt-3 border-t border-line pt-3">
            <p className="text-sm font-medium">{g.net}</p>
            <Money amount={summary.net} className={`text-2xl font-semibold ${summary.net < 0 ? "text-error" : ""}`} />
            <p className="text-xs text-muted">{g.netNote}</p>
          </div>
          {summary.gaps.length > 0 && (
            <ul className="mt-3 space-y-1.5" aria-label="What may be missing">
              {summary.gaps.map((gap) => (
                <li key={gap.kind} className={`flex gap-2 text-sm ${gap.kind === "no_expenses" ? "font-medium text-warning" : "text-muted"}`}>
                  <Info {...ICON} size={16} className="mt-0.5 shrink-0" />
                  {gapText(gap, t)}
                </li>
              ))}
            </ul>
          )}
        </section>

        <RecordButtons t={t} onRecord={(kind) => (setPrefill(null), setSheet(kind))} />

        <BusinessAccounts accounts={accounts} t={t} {...(onSweep ? { onSweep } : {})} />

        {summary.expensesByCategory.length > 0 && (
          <Breakdown title={g.spentOn} rows={summary.expensesByCategory.map((c) => ({ label: g.categories[c.category], amount: c.amount }))} total={summary.expenses} />
        )}
        {summary.salesByCategory.length > 1 && (
          <Breakdown title={g.soldBy} rows={summary.salesByCategory.map((c) => ({ label: g.categories[c.category], amount: c.amount }))} total={summary.sales} />
        )}

        {summary.sales + summary.expenses > 0 && (
          <section className="mx-5 mt-4">
            <h2 className="text-sm font-semibold">{g.methodsTitle}</h2>
            <ul className="mt-2 space-y-1 text-sm">
              {PAYMENT_METHODS.filter((m) => summary.byMethod[m].in + summary.byMethod[m].out > 0).map((m) => (
                <li key={m} className="flex justify-between gap-2">
                  <span>{g.methods[m]}</span>
                  <span className="money text-muted">{g.methodLine(formatCedis(summary.byMethod[m].in), formatCedis(summary.byMethod[m].out))}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <h2 className="mt-5 px-5 text-lg font-semibold">{g.records}</h2>
        <RecordList entries={shown} t={t} names={names} empty={g.noRecords} onCancel={setCancelling} />
        </>
        )}
        {!LIVE && <p className="mt-4 px-5 text-xs text-muted">{store.mode === "api" ? g.demoServer : g.demoLocal}</p>}
        {error && !sheet && !cancelling && !newInvoice && !openInvoice && !staffOpen && (
          <p role="alert" className="mx-5 mt-3 rounded-xl border border-error/30 bg-error/5 p-3 text-sm text-error">
            {error}
          </p>
        )}
      </main>

      {sheet && (
        <EntrySheet
          key={`${sheet}-${prefill ? "prefilled" : "blank"}`}
          store={store}
          t={t}
          kind={sheet}
          prefill={prefill}
          onClose={() => {
            setSheet(null);
            setPrefill(null);
          }}
        />
      )}
      {cancelling && <CancelSheet store={store} t={t} entry={cancelling} onClose={() => setCancelling(null)} />}
      {newInvoice && (
        <NewInvoiceSheet
          store={store}
          t={t}
          onClose={() => setNewInvoice(false)}
          onCreated={(id) => {
            setNewInvoice(false);
            setOpenInvoice(id);
          }}
        />
      )}
      {staffOpen && <StaffSheet store={store} t={t} onClose={() => setStaffOpen(false)} />}
      {openInvoice && <InvoiceSheet store={store} t={t} invoiceId={openInvoice} onClose={() => setOpenInvoice(null)} />}
    </div>
  );
}

function RecordButtons({ t, onRecord }: { t: Strings; onRecord: (kind: EntryKind) => void }) {
  const g = t.business;
  return (
    <div className="mt-4 grid grid-cols-2 gap-3 px-5">
      {(["sale", "expense"] as const).map((kind) => (
        <button
          key={kind}
          type="button"
          onClick={() => onRecord(kind)}
          className="flex min-h-16 items-center gap-3 rounded-2xl bg-brand px-4 text-left text-white dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]"
        >
          {kind === "sale" ? <ArrowDownLeft {...ICON} size={22} /> : <ArrowUpRight {...ICON} size={22} />}
          <span>
            <span className="block font-semibold">{kind === "sale" ? g.recordSale : g.recordExpense}</span>
            <span className="block text-xs opacity-80">{kind === "sale" ? g.saleHint : g.expenseHint}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

/** Records grouped by day. Only the owner gets onCancel. */
function RecordList({ entries, t, names, empty, onCancel }: { entries: BusinessEntry[]; t: Strings; names: ReadonlyMap<string, string>; empty: string; onCancel?: (e: BusinessEntry) => void }) {
  const g = t.business;
  const days = [...new Set(entries.map((e) => e.occurredOn))];
  if (entries.length === 0) return <p className="mt-2 px-5 text-sm text-muted">{empty}</p>;
  return (
    <>
      {days.map((day) => (
        <div key={day} className="mt-2">
          <h3 className="px-5 text-xs font-semibold tracking-wide text-muted uppercase">{dayLabel(day)}</h3>
          <ul className="mx-5 mt-1 divide-y divide-line rounded-2xl glass">
            {entries
              .filter((e) => e.occurredOn === day)
              .map((e) => (
                <li key={e.id} className={`px-4 py-3 ${e.voidedAt ? "opacity-70" : ""}`}>
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <p className={`font-medium ${e.voidedAt ? "line-through" : ""}`}>
                        {g.kind[e.kind]} · {g.categories[e.category]}
                      </p>
                      <p className="text-sm text-muted">
                        {g.methods[e.method]}
                        {e.note ? ` · ${e.note}` : ""}
                      </p>
                      {e.recordedBy && onCancel && <p className="text-xs text-muted">{g.recordedBy(names.get(e.recordedBy) ?? g.staff.title)}</p>}
                      {e.voidReason && <p className="mt-1 text-xs font-medium text-warning">{g.cancelledBecause(e.voidReason)}</p>}
                    </div>
                    <div className="text-right">
                      <Money amount={e.amount} signed={e.kind === "sale"} className={`font-semibold ${e.voidedAt ? "line-through" : e.kind === "sale" ? "text-success" : ""}`} />
                      {!e.voidedAt && onCancel && (
                        <button type="button" onClick={() => onCancel(e)} className="mt-1 block min-h-8 text-xs font-medium text-muted underline">
                          {g.cancel}
                        </button>
                      )}
                    </div>
                  </div>
                </li>
              ))}
          </ul>
        </div>
      ))}
    </>
  );
}

function gapText(gap: SummaryGap, t: Strings): string {
  const g = t.business.gaps;
  switch (gap.kind) {
    case "days_without_records":
      return g.days(gap.days);
    case "cancelled":
      return g.cancelled(gap.count);
    default:
      return g[gap.kind];
  }
}

function Breakdown({ title, rows, total }: { title: string; rows: Array<{ label: string; amount: Pesewas }>; total: Pesewas }) {
  return (
    <section className="mx-5 mt-4">
      <h2 className="text-sm font-semibold">{title}</h2>
      <ul className="mt-2 space-y-2">
        {rows.map((r) => (
          <li key={r.label}>
            <div className="flex justify-between gap-2 text-sm">
              <span>{r.label}</span>
              <span className="money">{formatCedis(r.amount)}</span>
            </div>
            <div aria-hidden className="mt-1 h-1.5 rounded-full bg-line">
              <div className="h-1.5 rounded-full bg-brand dark:bg-accent" style={{ width: `${total > 0 ? Math.max(2, Math.round((r.amount / total) * 100)) : 0}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ProfileForm({ store, t, initial, onDone }: { store: BusinessBackend; t: Strings; initial: { name: string; trade: string | null } | null; onDone: () => void }) {
  const g = t.business;
  const { error } = useSyncExternalStore(store.subscribe, store.getState);
  const [name, setName] = useState(initial?.name ?? "");
  const [trade, setTrade] = useState(initial?.trade ?? "");
  const [busy, setBusy] = useState(false);
  const field = "mt-1 min-h-11 w-full rounded-xl border border-line bg-canvas px-3 text-ink";
  const save = async () => {
    setBusy(true);
    const ok = await store.saveProfile(name, trade.trim() || null);
    setBusy(false);
    if (ok) onDone();
  };
  return (
    <main className="flex-1 overflow-y-auto px-5 pt-5 pb-6">
      <div className="flex items-start justify-between gap-2">
        <h2 className="text-xl font-semibold">{initial ? g.edit : g.setupTitle}</h2>
        {initial && (
          <button type="button" onClick={() => (store.clearError(), onDone())} aria-label={g.sheet.close} className="grid size-10 place-items-center rounded-full text-muted">
            <X {...ICON} size={20} />
          </button>
        )}
      </div>
      {!initial && <p className="mt-1 text-sm text-muted">{g.setupBody}</p>}
      <label className="mt-4 block text-sm font-medium">
        {g.nameLabel}
        <input className={field} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="mt-3 block text-sm font-medium">
        {g.tradeLabel}
        <input className={field} maxLength={40} value={trade} onChange={(e) => setTrade(e.target.value)} placeholder={g.tradeHint} />
      </label>
      {error && (
        <p role="alert" className="mt-3 rounded-xl border border-error/30 bg-error/5 p-3 text-sm text-error">
          {error}
        </p>
      )}
      <button
        type="button"
        disabled={name.trim().length < 2 || busy}
        onClick={() => void save()}
        className="mt-4 min-h-12 w-full rounded-xl bg-brand px-4 font-medium text-white disabled:opacity-50 dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]"
      >
        {g.save}
      </button>
    </main>
  );
}

function CancelSheet({ store, t, entry, onClose }: { store: BusinessBackend; t: Strings; entry: BusinessEntry; onClose: () => void }) {
  const g = t.business;
  const { error } = useSyncExternalStore(store.subscribe, store.getState);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const close = () => (store.clearError(), onClose());
  const confirm = async () => {
    setBusy(true);
    const ok = await store.cancel(entry.id, reason);
    setBusy(false);
    if (ok) close();
  };
  return (
    <div className="absolute inset-0 z-30 flex items-end bg-black/40" role="dialog" aria-modal="true" aria-labelledby="cancel-entry-title">
      <div className="w-full rounded-t-3xl bg-surface px-5 pt-5 pb-6">
        <h2 id="cancel-entry-title" className="text-lg font-semibold">
          {g.cancelTitle}
        </h2>
        <p className="mt-1 text-sm">
          {g.kind[entry.kind]} · {g.categories[entry.category]} · <Money amount={entry.amount} className="font-medium" />
        </p>
        <label className="mt-3 block text-sm font-medium">
          {g.reasonLabel}
          <input className="mt-1 min-h-11 w-full rounded-xl border border-line bg-canvas px-3 text-ink" autoFocus maxLength={120} value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
        <p className="mt-2 text-xs text-muted">{g.reasonHint}</p>
        {error && (
          <p role="alert" className="mt-3 rounded-xl border border-error/30 bg-error/5 p-3 text-sm text-error">
            {error}
          </p>
        )}
        <div className="mt-4 grid grid-cols-2 gap-3">
          <button type="button" onClick={close} className="min-h-12 rounded-xl border border-line font-medium">
            {g.keep}
          </button>
          <button type="button" disabled={reason.trim().length < 3 || busy} onClick={() => void confirm()} className="min-h-12 rounded-xl bg-error px-4 font-medium text-white disabled:opacity-50">
            {g.confirmCancel}
          </button>
        </div>
      </div>
    </div>
  );
}
