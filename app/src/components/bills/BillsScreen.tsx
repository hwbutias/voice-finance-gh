import { useEffect, useState, useSyncExternalStore } from "react";
import { ArrowLeft, Bell, BellRing, Bookmark, Droplet, QrCode, Smartphone, Store, Trash2, TriangleAlert, Tv, Wifi, Zap, type LucideIcon } from "lucide-react";
import { sameMerchantName } from "../../scan/names";
import type { BillCategory } from "../../../../src/billers.js";
import { DAYS_BEFORE_CHOICES, MAX_DUE_DAY } from "../../../../src/reminders.js";
import { formatCedis, parseCedis, type Pesewas } from "../../../../src/money.js";
import { rowStatus } from "../../activity/store";
import type { BillsFlow, SavedBiller } from "../../bills/store";
import type { Strings } from "../../i18n";
import { ICON } from "../icon";
import { Money } from "../Money";
import { StatusPill } from "../StatusPill";
import { ReceiptButton } from "../ReceiptSheet";

const CATEGORY_ICON: Record<BillCategory, LucideIcon> = { electricity: Zap, water: Droplet, tv: Tv, internet: Wifi, airtime: Smartphone, data: Smartphone, merchant: Store };

const primary =
  "flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 font-medium text-white disabled:opacity-50 dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)] focus-visible:outline-2 focus-visible:outline-accent";
const secondary = "flex min-h-11 w-full items-center justify-center rounded-xl border border-line bg-surface px-4 font-medium hover:border-accent focus-visible:outline-2 focus-visible:outline-accent";

type Props = { flow: BillsFlow; t: Strings; hidden: boolean; onBack: () => void };

/** Bills, airtime and data (PRD BILL-001): choose, check, confirm, approve on the provider's prompt, receipt. */
export function BillsScreen({ flow, t, hidden, onBack }: Props) {
  const state = useSyncExternalStore(flow.subscribe, flow.getState);
  const b = t.bills;
  const biller = flow.biller();

  useEffect(() => {
    void flow.load();
  }, [flow]);

  const back = () => {
    if (state.step === "choose") onBack();
    else if (state.step === "confirm") void flow.edit();
    else void flow.restart();
  };

  return (
    <div className="flex h-full flex-col bg-canvas">
      <header className="flex items-center gap-2 px-3 pt-3 pb-2">
        <button
          type="button"
          onClick={back}
          aria-label={t.accounts.back}
          className="grid size-12 place-items-center rounded-full hover:bg-line/60 focus-visible:outline-2 focus-visible:outline-accent"
        >
          <ArrowLeft {...ICON} size={22} />
        </button>
        <h1 className="flex-1 text-base font-semibold">{state.step === "choose" || !biller ? b.title : biller.name}</h1>
      </header>
      <main className="flex-1 overflow-y-auto px-5 pb-8">
        <p className="rounded-xl border border-dashed border-line p-3 text-xs text-muted">{b.demo}</p>
        {state.error && (
          <p role="alert" className="mt-3 rounded-xl border border-error/30 bg-error/5 p-3 text-sm text-error">
            {state.error}
          </p>
        )}
        {state.step === "choose" && <Choose flow={flow} t={t} />}
        {state.step === "details" && biller && <Details key={`${biller.id}:${state.savedId ?? ""}`} flow={flow} t={t} hidden={hidden} />}
        {state.step === "confirm" && <Confirm flow={flow} t={t} hidden={hidden} />}
        {state.step === "approve" && <Approve flow={flow} t={t} hidden={hidden} />}
        {state.step === "done" && <Done flow={flow} t={t} hidden={hidden} onHome={onBack} />}
      </main>
    </div>
  );
}

function Choose({ flow, t }: { flow: BillsFlow; t: Strings }) {
  const state = useSyncExternalStore(flow.subscribe, flow.getState);
  const b = t.bills;
  /** The saved biller whose reminder form is open. */
  const [reminderFor, setReminderFor] = useState<string | null>(null);
  // Merchants are paid by scanning their code (IMG-001), not chosen from this list.
  const listed = state.billers.filter((x) => x.category !== "merchant");
  const shown = state.only ? listed.filter((x) => state.only!.includes(x.id)) : listed;
  const categories = [...new Set(shown.map((x) => x.category))];
  return (
    <>
      {state.only && (
        <div role="status" className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-accent bg-surface p-3 text-sm">
          <span>{b.fromRequest}</span>
          <button type="button" onClick={() => flow.showAll()} className="shrink-0 font-medium text-ink underline underline-offset-2">
            {b.showAll}
          </button>
        </div>
      )}
      {state.saved.length > 0 && !state.only && (
        <section className="mt-4" aria-labelledby="saved-billers">
          <h2 id="saved-billers" className="mb-2 text-sm font-semibold">
            {b.saved}
          </h2>
          <ul className="divide-y divide-line rounded-2xl glass">
            {state.saved.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-x-1 pr-2">
                <button type="button" onClick={() => void flow.chooseSaved(s.id)} className="flex min-h-14 flex-1 items-center gap-3 px-4 text-left focus-visible:outline-2 focus-visible:outline-accent">
                  <Bookmark {...ICON} size={18} className="text-muted" />
                  <span>
                    <span className="block text-sm font-medium">{s.nickname ?? s.billerName}</span>
                    <span className="block text-xs text-muted">
                      {s.billerName} · {s.referenceMasked}
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setReminderFor(reminderFor === s.id ? null : s.id)}
                  aria-label={b.reminder.set(s.nickname ?? s.billerName)}
                  aria-expanded={reminderFor === s.id}
                  className={`grid size-11 place-items-center rounded-full hover:bg-line/60 focus-visible:outline-2 focus-visible:outline-accent ${s.reminder ? "text-brand dark:text-accent" : "text-muted"}`}
                >
                  {s.reminder ? <BellRing {...ICON} size={18} /> : <Bell {...ICON} size={18} />}
                </button>
                <button
                  type="button"
                  onClick={() => void flow.removeSaved(s.id)}
                  aria-label={b.remove(s.nickname ?? s.billerName)}
                  className="grid size-11 place-items-center rounded-full text-muted hover:bg-line/60 focus-visible:outline-2 focus-visible:outline-accent"
                >
                  <Trash2 {...ICON} size={18} />
                </button>
                {s.reminder && reminderFor !== s.id && (
                  <p className="basis-full px-4 pb-3 text-xs text-muted">{b.reminder.summary(s.reminder.dueDay, s.reminder.daysBefore, shortDate(s.reminder.nextDue))}</p>
                )}
                {reminderFor === s.id && <ReminderForm saved={s} flow={flow} t={t} onDone={() => setReminderFor(null)} />}
              </li>
            ))}
          </ul>
        </section>
      )}
      <h2 className="mt-5 mb-2 text-sm font-semibold">{b.all}</h2>
      {categories.map((category) => {
        const Icon = CATEGORY_ICON[category];
        return (
          <section key={category} className="mb-3" aria-label={b.categories[category]}>
            <h3 className="mb-1.5 text-xs font-medium tracking-wide text-muted uppercase">{b.categories[category]}</h3>
            <ul className="grid grid-cols-2 gap-2">
              {shown
                .filter((x) => x.category === category)
                .map((x) => (
                  <li key={x.id}>
                    <button type="button" onClick={() => flow.choose(x.id)} className="flex min-h-14 w-full items-center gap-2 rounded-xl border border-line bg-surface px-3 text-left text-sm font-medium hover:border-accent focus-visible:outline-2 focus-visible:outline-accent">
                      <Icon {...ICON} size={18} className="shrink-0 text-muted" />
                      {x.name}
                    </button>
                  </li>
                ))}
            </ul>
          </section>
        );
      })}
    </>
  );
}

function Details({ flow, t, hidden }: { flow: BillsFlow; t: Strings; hidden: boolean }) {
  const state = useSyncExternalStore(flow.subscribe, flow.getState);
  const biller = flow.biller()!;
  const b = t.bills;
  const [amountText, setAmountText] = useState(state.prefillAmount !== null && !biller.bundles ? (state.prefillAmount / 100).toFixed(2) : "");
  const [bundleId, setBundleId] = useState<string | null>(null);
  const [sourceId, setSourceId] = useState(state.accounts[0]?.id ?? "");
  const [amountError, setAmountError] = useState<string | null>(null);
  const [picked, setPicked] = useState(false);
  const checked = state.lookup !== null;

  /** The amount or bundle as entered, or null (with the reason shown) if it isn't valid yet. */
  const howMuch = (showError: boolean): { amount: Pesewas } | { bundleId: string } | null => {
    if (biller.bundles) return bundleId ? { bundleId } : null;
    const parsed = parseCedis(amountText);
    if (!parsed.ok || parsed.pesewas < biller.min || parsed.pesewas > biller.max) {
      if (showError) setAmountError(b.limits(formatCedis(biller.min), formatCedis(biller.max)));
      return null;
    }
    setAmountError(null);
    return { amount: parsed.pesewas };
  };
  // Fees shown only for the amount they were quoted for.
  const current = biller.bundles ? (bundleId ? { bundleId } : null) : (() => {
    const parsed = parseCedis(amountText);
    return parsed.ok ? { amount: parsed.pesewas } : null;
  })();
  const routes = current && state.routesFor === `${"amount" in current ? current.amount : ""}|${"bundleId" in current ? current.bundleId : ""}` ? state.routes : null;
  const routeOf = (id: string) => routes?.find((r) => r.accountId === id) ?? null;

  const findCheapest = async (input: { amount: Pesewas } | { bundleId: string }) => {
    const best = await flow.compare(input);
    if (best) setSourceId(best);
    setPicked(best !== null);
    return best;
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checked) {
      void flow.lookUp();
      return;
    }
    const input = howMuch(true);
    if (!input) return;
    // ROUTE-001: asked for the lowest fee and not compared yet for this amount: compare first and
    // show the result; the user continues with the account in view (never paid from silently).
    if (state.cheapestAsked && !routes) {
      await findCheapest(input);
      return;
    }
    if (routeOf(sourceId) && routeOf(sourceId)!.status !== "ok") return;
    void flow.prepare({ sourceAccountId: sourceId, ...input });
  };

  return (
    <form onSubmit={submit} className="mt-4 space-y-4" noValidate>
      {state.savedId === null && (
        <div>
          <label htmlFor="bill-ref" className="mb-1.5 block text-sm font-medium">
            {b.referenceLabel(biller.referenceLabel)}
          </label>
          <div className="flex gap-2">
            <input
              id="bill-ref"
              inputMode={biller.isPhone ? "tel" : biller.kind === "merchant" ? "text" : "numeric"}
              autoComplete="off"
              readOnly={state.qr !== null}
              value={state.reference}
              onChange={(e) => flow.setReference(e.target.value)}
              className="min-h-12 flex-1 rounded-xl border border-line bg-surface px-3 text-base focus-visible:outline-2 focus-visible:outline-accent"
            />
            {!checked && (
              <button type="submit" disabled={state.busy || state.reference.trim() === ""} className="min-h-12 rounded-xl bg-brand px-4 font-medium text-white disabled:opacity-50 dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]">
                {b.check}
              </button>
            )}
          </div>
          {biller.demoReference && !checked && !state.qr && (
            <button type="button" onClick={() => flow.setReference(biller.demoReference!)} className="mt-1.5 text-sm font-medium text-ink underline underline-offset-2">
              {b.tryDemo(biller.demoReference)}
            </button>
          )}
        </div>
      )}

      {state.lookup && state.qr && (
        <div className="space-y-2">
          <p className="flex items-start gap-2 rounded-xl bg-surface p-3 text-sm text-muted">
            <QrCode {...ICON} size={16} className="mt-0.5 shrink-0" />
            {b.qr.fromCode}
          </p>
          {state.lookup.customerName && !sameMerchantName(state.qr.codeName, state.lookup.customerName) && (
            <p role="alert" className="flex items-start gap-2 rounded-xl border border-warning/50 bg-warning/[0.06] p-3 text-sm text-warning">
              <TriangleAlert {...ICON} size={16} className="mt-0.5 shrink-0" />
              {b.qr.nameDiffers(state.qr.codeName, state.lookup.customerName)}
            </p>
          )}
        </div>
      )}

      {state.lookup && (
        <>
          <dl role="status" className="divide-y divide-line rounded-2xl glass px-4">
            <div className="flex justify-between gap-4 py-2.5 text-sm">
              <dt className="text-muted">{b.reference}</dt>
              <dd className="font-medium">{state.lookup.referenceMasked}</dd>
            </div>
            {state.lookup.customerName && (
              <div className="flex justify-between gap-4 py-2.5 text-sm">
                <dt className="text-muted">{b.onRecord}</dt>
                <dd className="font-medium">{state.lookup.customerName}</dd>
              </div>
            )}
            {state.lookup.outstanding !== null && (
              <div className="flex justify-between gap-4 py-2.5 text-sm">
                <dt className="text-muted">{b.due}</dt>
                <dd className="font-medium">
                  <Money amount={state.lookup.outstanding} hidden={hidden} />
                </dd>
              </div>
            )}
          </dl>

          {biller.bundles ? (
            <fieldset>
              <legend className="mb-1.5 text-sm font-medium">{b.bundle}</legend>
              <div className="space-y-2">
                {biller.bundles.map((x) => (
                  <label key={x.id} className="flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-xl border border-line bg-surface px-3 has-[:checked]:border-accent">
                    <span className="flex items-center gap-2 text-sm">
                      <input type="radio" name="bundle" value={x.id} checked={bundleId === x.id} onChange={() => setBundleId(x.id)} />
                      {x.label}
                    </span>
                    <Money amount={x.price} className="text-sm font-medium" />
                  </label>
                ))}
              </div>
            </fieldset>
          ) : (
            <div>
              <label htmlFor="bill-amount" className="mb-1.5 block text-sm font-medium">
                {b.amount}
              </label>
              <input
                id="bill-amount"
                inputMode="decimal"
                autoComplete="off"
                value={amountText}
                readOnly={state.qr?.amountFixed === true}
                onChange={(e) => {
                  setAmountText(e.target.value);
                  setAmountError(null);
                }}
                aria-describedby="bill-amount-help"
                aria-invalid={amountError !== null}
                className="min-h-12 w-full rounded-xl border border-line bg-surface px-3 text-base focus-visible:outline-2 focus-visible:outline-accent"
              />
              <p id="bill-amount-help" className={`mt-1 text-xs ${amountError ? "text-error" : "text-muted"}`}>
                {amountError ?? (state.qr?.amountFixed ? b.qr.amountFixed : b.limits(formatCedis(biller.min), formatCedis(biller.max)))}
              </p>
              {state.lookup.outstanding !== null && (
                <button type="button" onClick={() => setAmountText((state.lookup!.outstanding! / 100).toFixed(2))} className="mt-1 text-sm font-medium text-ink underline underline-offset-2">
                  {b.payDue}
                </button>
              )}
            </div>
          )}

          <div>
            <fieldset>
              <legend className="mb-1.5 text-sm font-medium">{b.from}</legend>
              {state.cheapestAsked && !routes && <p className="mb-2 text-xs text-muted">{b.cheapestAsked}</p>}
              <div className="space-y-2">
                {state.accounts.map((a) => {
                  const route = routeOf(a.id);
                  const usable = !route || route.status === "ok";
                  return (
                    <label
                      key={a.id}
                      className={`flex min-h-12 items-center justify-between gap-3 rounded-xl border border-line bg-surface px-3 py-2 has-[:checked]:border-accent ${usable ? "cursor-pointer" : "cursor-not-allowed opacity-60"}`}
                    >
                      <span className="flex min-w-0 items-center gap-2 text-sm">
                        <input
                          type="radio"
                          name="bill-from"
                          value={a.id}
                          disabled={!usable}
                          checked={sourceId === a.id}
                          onChange={() => {
                            setSourceId(a.id);
                            setPicked(false);
                          }}
                        />
                        <span className="min-w-0">
                          <span className="flex flex-wrap items-center gap-2 font-medium">
                            {a.name}
                            {route?.recommended && <span className="rounded-full bg-accent/15 px-2 py-0.5 text-xs font-semibold">{t.voice.route.cheapest}</span>}
                          </span>
                          <span className="block text-xs text-muted">
                            {route
                              ? route.status === "ok" && route.fee !== null
                                ? [t.voice.route.fee(formatCedis(route.fee)), route.arrival ? t.voice.route.arrival[route.arrival] : null].filter(Boolean).join(" · ")
                                : t.voice.route.status[route.status]
                              : a.masked}
                          </span>
                        </span>
                      </span>
                      {a.available !== null && <Money amount={a.available} hidden={hidden} className="shrink-0 text-sm text-muted" />}
                    </label>
                  );
                })}
              </div>
              <button
                type="button"
                disabled={state.busy}
                onClick={() => {
                  const input = howMuch(true);
                  if (input) void findCheapest(input);
                }}
                className={`${secondary} mt-2`}
              >
                {b.findCheapest}
              </button>
              <p role="status" className="mt-1 text-xs text-muted">
                {routes && picked ? b.cheapestPicked : routes ? t.voice.route.note : ""}
              </p>
            </fieldset>
          </div>

          <button type="submit" disabled={state.busy || !sourceId || (biller.bundles !== null && !bundleId)} className={primary}>
            {b.continue}
          </button>
        </>
      )}
    </form>
  );
}

function Summary({ flow, t, hidden }: { flow: BillsFlow; t: Strings; hidden: boolean }) {
  const p = flow.getState().payment!;
  const from = flow.getState().paidFrom;
  const r = t.voice.route;
  const b = t.bills;
  const row = (label: string, value: React.ReactNode, strong = false) => (
    <div className="flex items-start justify-between gap-4 py-2.5">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className={`text-right text-sm ${strong ? "font-semibold" : "font-medium"}`}>{value}</dd>
    </div>
  );
  return (
    <dl className="divide-y divide-line rounded-2xl glass px-4">
      {row(b.biller, p.billerName)}
      {row(b.reference, p.referenceMasked)}
      {p.customerName && row(b.customer, p.customerName)}
      {p.bundleLabel && row(b.bundleRow, p.bundleLabel)}
      {from?.name &&
        row(
          t.bills.from,
          <span className="block">
            {from.name}
            {(from.cheapest || from.arrival) && (
              <span className="block text-xs font-normal text-muted">{[from.cheapest ? r.cheapestOf(from.usable) : null, from.arrival ? r.arrival[from.arrival] : null].filter(Boolean).join(" · ")}</span>
            )}
          </span>,
        )}
      {row(t.activity.amount, <Money amount={p.amount} hidden={hidden} />)}
      {row(b.fee, <Money amount={p.fee} hidden={hidden} />)}
      {row(b.total, <Money amount={p.total} hidden={hidden} />, true)}
    </dl>
  );
}

function Confirm({ flow, t, hidden }: { flow: BillsFlow; t: Strings; hidden: boolean }) {
  const state = useSyncExternalStore(flow.subscribe, flow.getState);
  return (
    <div className="mt-4 space-y-3">
      <h2 className="text-lg font-semibold">{t.bills.confirmTitle}</h2>
      <Summary flow={flow} t={t} hidden={hidden} />
      <button type="button" disabled={state.busy} onClick={() => void flow.confirm()} className={primary}>
        {t.bills.confirm}
      </button>
      <button type="button" disabled={state.busy} onClick={() => void flow.edit()} className={secondary}>
        {t.bills.change}
      </button>
    </div>
  );
}

function Approve({ flow, t, hidden }: { flow: BillsFlow; t: Strings; hidden: boolean }) {
  const state = useSyncExternalStore(flow.subscribe, flow.getState);
  const b = t.bills;
  const p = state.payment!;
  return (
    <div className="mt-4 space-y-3">
      <h2 className="text-lg font-semibold">{b.approveTitle}</h2>
      <p className="text-sm">{b.approveHelp}</p>
      {p.instructions && <p className="rounded-xl border border-line bg-surface p-3 text-sm">{p.instructions}</p>}
      <Summary flow={flow} t={t} hidden={hidden} />
      <button type="button" disabled={state.busy} onClick={() => void flow.submit()} className={primary}>
        {b.approved}
      </button>
      <div className="rounded-xl border border-dashed border-warning/60 p-3">
        <p className="mb-2 text-xs text-muted">{b.demoControls}</p>
        <div className="flex gap-2">
          <button type="button" onClick={() => void flow.backend.approveDemo(p)} className={secondary}>
            {b.simulateApprove}
          </button>
          <button type="button" onClick={() => void flow.backend.declineDemo(p)} className={secondary}>
            {b.simulateDecline}
          </button>
        </div>
      </div>
    </div>
  );
}

function Done({ flow, t, hidden, onHome }: { flow: BillsFlow; t: Strings; hidden: boolean; onHome: () => void }) {
  const state = useSyncExternalStore(flow.subscribe, flow.getState);
  const b = t.bills;
  const p = state.payment!;
  return (
    <div className="mt-4 space-y-3">
      <section className="rounded-2xl glass p-5 text-center">
        <h2 className="text-sm text-muted">{b.doneTitle}</h2>
        <p className="mt-1 text-3xl font-semibold">
          <Money amount={p.amount} hidden={hidden} />
        </p>
        <div className="mt-2 flex justify-center">
          <StatusPill status={rowStatus(p.status)} t={t} />
        </div>
        <p className="mt-1 text-sm">{t.voice.states[p.status]}</p>
      </section>
      {p.token && (
        <section className="rounded-2xl border border-accent bg-surface p-4" aria-labelledby="token-heading">
          <h3 id="token-heading" className="text-sm font-medium">
            {b.token}
          </h3>
          <p className="money mt-1 text-xl font-semibold tracking-wide">{p.token}</p>
          <p className="mt-1 text-xs text-muted">{b.tokenDemo}</p>
        </section>
      )}
      <Summary flow={flow} t={t} hidden={hidden} />
      {p.status === "successful" && <ReceiptButton load={() => flow.receipt()} t={t} hidden={hidden} />}
      {state.savedId === null && state.qr === null &&
        (state.savedNow ? (
          <p role="status" className="text-sm text-success">
            {b.savedNow}
          </p>
        ) : (
          <button type="button" onClick={() => void flow.saveBiller()} className={secondary}>
            {b.saveBiller}
          </button>
        ))}
      <button type="button" onClick={() => void flow.restart()} className={primary}>
        {b.payAnother}
      </button>
      <button type="button" onClick={onHome} className={secondary}>
        {b.backHome}
      </button>
    </div>
  );
}

const shortDate = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** Set, change or turn off a saved biller's monthly reminder. It only reminds. */
function ReminderForm({ saved, flow, t, onDone }: { saved: SavedBiller; flow: BillsFlow; t: Strings; onDone: () => void }) {
  const r = t.bills.reminder;
  const [dueDay, setDueDay] = useState(saved.reminder?.dueDay ?? 1);
  const [daysBefore, setDaysBefore] = useState(saved.reminder?.daysBefore ?? 3);
  const [busy, setBusy] = useState(false);
  const run = async (setting: { dueDay: number; daysBefore: number } | null) => {
    setBusy(true);
    const ok = await flow.setReminder(saved.id, setting);
    setBusy(false);
    if (ok) onDone();
  };
  const field = "mt-1 min-h-11 w-full rounded-xl border border-line bg-canvas px-3 text-ink";
  return (
    <form
      className="basis-full px-4 pb-4"
      aria-label={r.set(saved.nickname ?? saved.billerName)}
      onSubmit={(e) => {
        e.preventDefault();
        void run({ dueDay, daysBefore });
      }}
    >
      <p className="text-sm font-semibold">{r.title}</p>
      <p className="mt-1 text-xs text-muted">{r.intro}</p>
      <div className="mt-2 grid grid-cols-2 gap-3">
        <label className="block text-sm font-medium">
          {r.dueDay}
          <select className={field} value={dueDay} onChange={(e) => setDueDay(Number(e.target.value))}>
            {Array.from({ length: MAX_DUE_DAY }, (_, i) => i + 1).map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>
        </label>
        <label className="block text-sm font-medium">
          {r.before}
          <select className={field} value={daysBefore} onChange={(e) => setDaysBefore(Number(e.target.value))}>
            {DAYS_BEFORE_CHOICES.map((n) => (
              <option key={n} value={n}>{r.beforeOption(n)}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="mt-3 flex gap-2">
        <button type="submit" disabled={busy} className="min-h-11 flex-1 rounded-xl bg-brand px-4 font-medium text-white disabled:opacity-50 dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]">
          {r.save}
        </button>
        {saved.reminder ? (
          <button type="button" disabled={busy} onClick={() => void run(null)} className="min-h-11 rounded-xl border border-line px-4 font-medium disabled:opacity-50">
            {r.off}
          </button>
        ) : (
          <button type="button" onClick={onDone} className="min-h-11 rounded-xl border border-line px-4 font-medium">
            {r.cancel}
          </button>
        )}
      </div>
    </form>
  );
}
