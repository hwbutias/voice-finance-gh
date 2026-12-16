/**
 * Bills, airtime and data (PRD BILL-001), step by step:
 *
 * The assistant can start it filled in (prefill: "buy me 20 cedis airtime").
 *
 *   choose → details (reference, checked with the biller; amount or bundle; account)
 *          → confirm (name on the bill, amount, fee) → approve (on the provider's own prompt)
 *          → done (receipt; a DEMO token for prepaid electricity)
 *
 * BillsFlow holds the steps; a BillsBackend does the work: LocalBills (this
 * file, in the browser) or ApiBills (api-backend.ts, the dev server). The app
 * never asks for a PIN, password or OTP: approval happens on the provider's prompt.
 */

import type { LocalSafety } from "../safety/store";
import { checkReminder, nextDueDate, reminderDue, type ReminderSetting } from "../../../src/reminders.js";
import {
  DEMO_BILLERS,
  DEMO_REFERENCES,
  REFERENCE_WORDS,
  billAmount,
  billersMatching,
  billRecipientId,
  demoToken,
  findBiller,
  lookupBill,
  maskReference,
  type BillCategory,
  type Biller,
} from "../../../src/billers.js";
import { createTransaction, transition, type Transaction, type TransactionEvent, type TransactionStatus } from "../../../src/lifecycle.js";
import { add, pesewas, type Pesewas } from "../../../src/money.js";
import { DEMO_PROVIDERS } from "../../../src/provider/demo-data.js";
import { MockProvider } from "../../../src/provider/mock.js";
import { maskNumber } from "../accounts/store";
import { compareRoutes, type Route } from "../../../src/routing.js";
import type { Receipt } from "../../../src/receipts.js";
import { completedAt, LocalReceipts } from "../receipts/local";

export type BillerInfo = {
  id: string;
  name: string;
  category: BillCategory;
  kind: Biller["kind"];
  referenceLabel: string;
  isPhone: boolean;
  min: Pesewas;
  max: Pesewas;
  bundles: { id: string; label: string; price: Pesewas }[] | null;
  demoReference: string | null;
};

/** "Remind me N days before day D of each month". nextDue: YYYY-MM-DD. */
export type BillReminder = { dueDay: number; daysBefore: number; nextDue: string };
export type SavedBiller = {
  id: string;
  billerId: string;
  billerName: string;
  nickname: string | null;
  referenceMasked: string;
  customerName: string | null;
  reminder: BillReminder | null;
};
export type BillLookupInfo = { referenceMasked: string; customerName: string | null; outstanding: Pesewas | null };
/** An account to pay from, with its balance (null if its provider didn't answer). */
export type PayFrom = { id: string; name: string; masked: string; available: Pesewas | null };

/** The default account first; without one, the account with the most money first. */
export function orderPayFrom(list: PayFrom[], defaultId: string | null): PayFrom[] {
  return [...list].sort((a, b) => Number(b.id === defaultId) - Number(a.id === defaultId) || (b.available ?? -1) - (a.available ?? -1));
}

export type BillPayment = {
  id: string;
  status: TransactionStatus;
  amount: Pesewas;
  fee: Pesewas;
  total: Pesewas;
  billerName: string;
  customerName: string | null;
  referenceMasked: string;
  bundleLabel: string | null;
  /** DEMO prepaid token, once paid. */
  token: string | null;
  /** What the provider says to do on its prompt. */
  instructions: string | null;
  /** True when the provider still waits for the user's approval. */
  waiting: boolean;
};

export type BillAnswer<T> = { ok: true; value: T } | { ok: false; error: string; message: string };

/** Which bill and how much, without the account to pay from. */
export type BillTarget = { amount?: Pesewas; bundleId?: string } & ({ billerId: string; reference: string } | { savedId: string });
export type PrepareBill = { sourceAccountId: string } & BillTarget;

export interface BillsBackend {
  readonly mode: "local" | "api";
  catalogue(): Promise<BillAnswer<{ billers: BillerInfo[]; saved: SavedBiller[] }>>;
  accounts(): Promise<PayFrom[]>;
  lookup(billerId: string, reference: string): Promise<BillAnswer<BillLookupInfo>>;
  /** ROUTE-001: every account's provider quotes this bill (read-only); best first. */
  routes(input: BillTarget): Promise<BillAnswer<Route[]>>;
  prepare(input: PrepareBill): Promise<BillAnswer<BillPayment>>;
  /** The user confirms what they saw; the provider's own approval prompt starts. */
  confirm(payment: BillPayment): Promise<BillAnswer<BillPayment>>;
  submit(payment: BillPayment): Promise<BillAnswer<BillPayment>>;
  cancel(payment: BillPayment): Promise<void>;
  /** The receipt once the provider confirmed success (BILL-05); null before. */
  receipt(payment: BillPayment): Promise<Receipt | null>;
  save(billerId: string, reference: string, nickname?: string): Promise<BillAnswer<SavedBiller>>;
  remove(savedId: string): Promise<BillAnswer<null>>;
  /** A reminder only reminds: paying still goes through these steps and the provider's approval. */
  setReminder(savedId: string, setting: ReminderSetting): Promise<BillAnswer<SavedBiller>>;
  clearReminder(savedId: string): Promise<BillAnswer<SavedBiller>>;
  // ---- demo controls: stand in for the user on the provider's prompt ----
  approveDemo(payment: BillPayment): Promise<void>;
  declineDemo(payment: BillPayment): Promise<void>;
}

export const toBillerInfo = (b: Biller): BillerInfo => ({
  id: b.id,
  name: b.name,
  category: b.category,
  kind: b.kind,
  referenceLabel: REFERENCE_WORDS[b.reference],
  isPhone: b.reference === "phone_number",
  min: b.min,
  max: b.max,
  bundles: b.bundles?.map((x) => ({ ...x })) ?? null,
  demoReference: DEMO_REFERENCES[b.id] ?? null,
});

// ---------------------------------------------------------------------------
// The steps
// ---------------------------------------------------------------------------

export type BillsStep = "choose" | "details" | "confirm" | "approve" | "done";

export type BillsState = {
  loaded: boolean;
  step: BillsStep;
  billers: BillerInfo[];
  saved: SavedBiller[];
  accounts: PayFrom[];
  /** The chosen biller, and the saved one if it came from the saved list. */
  billerId: string | null;
  savedId: string | null;
  reference: string;
  lookup: BillLookupInfo | null;
  payment: BillPayment | null;
  /** Set once "Save this biller" was used for this payment. */
  savedNow: boolean;
  /** From the assistant: only these billers fit the request (the user can show all). */
  only: string[] | null;
  /** From the assistant: the number and amount the user said. */
  prefillReference: string | null;
  prefillAmount: Pesewas | null;
  /** ROUTE-001: the user asked the assistant for the account with the lowest fee. */
  cheapestAsked: boolean;
  /** IMG-001: this payment came from a scanned code; what it fixed can't be changed here. */
  qr: QrPrefill | null;
  /** The accounts compared for this bill and amount (best first), and which amount they were for. */
  routes: Route[] | null;
  routesFor: string | null;
  /** On the confirmation: the account paid from, and whether it was the cheapest of those compared. */
  paidFrom: { name: string; cheapest: boolean; usable: number; arrival: Route["arrival"] } | null;
  busy: boolean;
  error: string | null;
};

const EMPTY: BillsState = {
  loaded: false,
  step: "choose",
  billers: [],
  saved: [],
  accounts: [],
  billerId: null,
  savedId: null,
  reference: "",
  lookup: null,
  payment: null,
  savedNow: false,
  only: null,
  prefillReference: null,
  prefillAmount: null,
  cheapestAsked: false,
  qr: null,
  routes: null,
  routesFor: null,
  paidFrom: null,
  busy: false,
  error: null,
};

/** What the assistant understood (see VoiceSession's BillHandoff). */
export type BillPrefill = {
  category: "airtime" | "data" | null;
  billerWords: string | null;
  reference: string | null;
  amount: Pesewas | null;
  cheapest?: boolean;
  qr?: QrPrefill;
  /** IMG-001 part 2: the biller the user picked from a bill or invoice. Everything stays editable. */
  billerId?: string;
};

/** IMG-001: a scanned merchant code: which merchant, the name printed on it, and whether it set the amount. */
export type QrPrefill = { billerId: string; codeName: string; amountFixed: boolean };

/** Which amount or bundle a comparison was for: a new one needs comparing again. */
const routesKey = (input: { amount?: Pesewas; bundleId?: string }) => `${input.amount ?? ""}|${input.bundleId ?? ""}`;

export const STILL_WAITING_BILL = "Still waiting for your approval on the provider's prompt.";

export class BillsFlow {
  private state: BillsState = EMPTY;
  private readonly listeners = new Set<() => void>();

  /** Applied by every load() until the user starts over (restart). */
  private pendingPrefill: BillPrefill | null = null;

  constructor(readonly backend: BillsBackend) {}

  /** The receipt of the payment just made (BILL-05); null until the provider confirms success. */
  receipt() {
    const payment = this.state.payment;
    return payment ? this.backend.receipt(payment) : Promise.resolve(null);
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  getState = () => this.state;
  private set(change: Partial<BillsState>) {
    this.state = { ...this.state, ...change };
    for (const l of this.listeners) l();
  }

  biller(): BillerInfo | null {
    return this.state.billers.find((b) => b.id === this.state.billerId) ?? null;
  }

  async load(): Promise<boolean> {
    const [catalogue, accounts] = await Promise.all([this.backend.catalogue(), this.backend.accounts().catch(() => [])]);
    if (!catalogue.ok) {
      this.set({ error: catalogue.message, loaded: true });
      return false;
    }
    this.set({ ...EMPTY, loaded: true, billers: catalogue.value.billers, saved: catalogue.value.saved, accounts });
    if (this.pendingPrefill) this.applyPrefill(this.pendingPrefill);
    // Kept until restart(), like a prefill: the screen may load more than once while opening.
    const saved = this.pendingSaved;
    if (saved && this.state.saved.some((s) => s.id === saved)) await this.chooseSaved(saved);
    return true;
  }

  private pendingSaved: string | null = null;
  /** Open on a saved biller (from a bill reminder). Applied by the next load(). */
  openSaved(savedId: string) {
    this.pendingPrefill = null;
    this.pendingSaved = savedId;
  }

  /**
   * Start from what the user asked the assistant ("buy me 20 cedis airtime",
   * "pay my internet bill"). Nothing is paid: the user still checks the
   * number, confirms and approves on the provider's prompt.
   */
  /** Applied by the next load(), which the Bills screen does when it opens. */
  prefill(request: BillPrefill) {
    this.pendingPrefill = request;
  }

  private applyPrefill(request: BillPrefill) {
    if (request.qr) {
      // A scanned code names the merchant and reference: check them with the provider straight away.
      const qr = request.qr;
      this.set({ ...EMPTY, loaded: true, billers: this.state.billers, saved: this.state.saved, accounts: this.state.accounts, prefillReference: request.reference, prefillAmount: request.amount, qr });
      this.choose(qr.billerId);
      void this.lookUp();
      return;
    }
    if (request.billerId && this.state.billers.some((b) => b.id === request.billerId)) {
      this.set({ ...EMPTY, loaded: true, billers: this.state.billers, saved: this.state.saved, accounts: this.state.accounts, prefillReference: request.reference, prefillAmount: request.amount });
      this.choose(request.billerId);
      if (request.reference) void this.lookUp();
      return;
    }
    const ids =
      request.category !== null
        ? this.state.billers.filter((b) => b.category === request.category).map((b) => b.id)
        : billersMatching(request.billerWords ?? "").map((b) => b.id).filter((id) => this.state.billers.some((b) => b.id === id));
    this.set({ ...EMPTY, loaded: true, billers: this.state.billers, saved: this.state.saved, accounts: this.state.accounts, prefillReference: request.reference, prefillAmount: request.amount, cheapestAsked: request.cheapest === true });
    // A saved biller that fits, when the user didn't say a number: use it.
    const saved = request.reference === null ? this.state.saved.filter((x) => ids.includes(x.billerId)) : [];
    if (saved.length === 1) return void this.chooseSaved(saved[0]!.id);
    if (ids.length === 1) return this.choose(ids[0]!);
    if (ids.length > 1) this.set({ only: ids });
  }

  /** Show every biller again, not only those that fit the request. */
  showAll() {
    this.set({ only: null });
  }

  /** Back to the biller list (cancels a payment that was not sent). */
  async restart() {
    const p = this.state.payment;
    if (p && (p.status === "awaiting_confirmation" || p.status === "awaiting_authentication")) await this.backend.cancel(p);
    const catalogue = await this.backend.catalogue();
    this.pendingPrefill = null;
    this.pendingSaved = null;
    this.set({ ...EMPTY, loaded: true, billers: this.state.billers, accounts: this.state.accounts, saved: catalogue.ok ? catalogue.value.saved : this.state.saved });
  }

  choose(billerId: string, reference = "") {
    const said = reference || this.state.prefillReference || "";
    this.set({ step: "details", billerId, savedId: null, reference: said, lookup: null, payment: null, error: null, savedNow: false, routes: null, routesFor: null });
  }

  /** A saved biller: its reference is already known, so check it with the biller straight away. */
  async chooseSaved(savedId: string) {
    const saved = this.state.saved.find((s) => s.id === savedId);
    if (!saved) return;
    this.set({
      step: "details",
      billerId: saved.billerId,
      savedId,
      reference: "",
      lookup: { referenceMasked: saved.referenceMasked, customerName: saved.customerName, outstanding: null },
      payment: null,
      error: null,
      savedNow: false,
      routes: null,
      routesFor: null,
    });
  }

  setReference(reference: string) {
    this.set({ reference, lookup: null, error: null, routes: null, routesFor: null });
  }

  /**
   * ROUTE-001: ask every account's provider to quote this bill. Returns the
   * cheapest account that can pay (the screen selects it, in view), or null.
   */
  async compare(input: { amount?: Pesewas; bundleId?: string }): Promise<string | null> {
    const { billerId, savedId, reference } = this.state;
    if (!billerId) return null;
    this.set({ busy: true, error: null });
    const r = await this.backend.routes({ ...input, ...(savedId ? { savedId } : { billerId, reference }) });
    if (!r.ok) {
      this.set({ busy: false, error: r.message, routes: null, routesFor: null });
      return null;
    }
    this.set({ busy: false, routes: r.value, routesFor: routesKey(input) });
    return r.value.find((x) => x.recommended)?.accountId ?? null;
  }

  async lookUp(): Promise<boolean> {
    const billerId = this.state.billerId;
    if (!billerId) return false;
    this.set({ busy: true, error: null });
    const r = await this.backend.lookup(billerId, this.state.reference);
    this.set(r.ok ? { busy: false, lookup: r.value } : { busy: false, lookup: null, error: r.message });
    return r.ok;
  }

  async prepare(input: { sourceAccountId: string; amount?: Pesewas; bundleId?: string }): Promise<boolean> {
    const { billerId, savedId, reference } = this.state;
    if (!billerId) return false;
    this.set({ busy: true, error: null });
    const target = savedId ? { savedId } : { billerId, reference };
    const r = await this.backend.prepare({ ...input, ...target });
    // Only a comparison for this same amount says anything about the account chosen.
    const routes = this.state.routesFor === routesKey(input) ? this.state.routes : null;
    const route = routes?.find((x) => x.accountId === input.sourceAccountId);
    const usable = routes?.filter((x) => x.status === "ok").length ?? 0;
    const paidFrom = {
      name: this.state.accounts.find((a) => a.id === input.sourceAccountId)?.name ?? route?.name ?? "",
      cheapest: route?.recommended === true && usable > 1,
      usable,
      arrival: route?.arrival ?? null,
    };
    this.set(r.ok ? { busy: false, step: "confirm", payment: r.value, paidFrom } : { busy: false, error: r.message });
    return r.ok;
  }

  /** "Go back and change": cancels the unsent payment, keeps the biller and reference. */
  async edit() {
    const p = this.state.payment;
    if (p) await this.backend.cancel(p);
    this.set({ step: "details", payment: null, error: null });
  }

  async confirm(): Promise<boolean> {
    const p = this.state.payment;
    if (!p) return false;
    this.set({ busy: true, error: null });
    const r = await this.backend.confirm(p);
    this.set(r.ok ? { busy: false, step: "approve", payment: r.value } : { busy: false, error: r.message });
    return r.ok;
  }

  /** After the user approved on the provider's prompt. */
  async submit(): Promise<boolean> {
    const p = this.state.payment;
    if (!p) return false;
    this.set({ busy: true, error: null });
    const r = await this.backend.submit(p);
    if (!r.ok) {
      this.set({ busy: false, error: r.message });
      return false;
    }
    if (r.value.waiting) {
      this.set({ busy: false, payment: r.value, error: STILL_WAITING_BILL });
      return false;
    }
    this.set({ busy: false, step: "done", payment: r.value });
    return true;
  }

  async saveBiller(nickname?: string): Promise<boolean> {
    const { billerId, reference, savedId } = this.state;
    if (!billerId || savedId) return false;
    const r = await this.backend.save(billerId, reference, nickname);
    if (!r.ok) {
      this.set({ error: r.message });
      return false;
    }
    this.set({ savedNow: true, saved: [...this.state.saved.filter((s) => s.id !== r.value.id), r.value] });
    return true;
  }

  async removeSaved(savedId: string) {
    const r = await this.backend.remove(savedId);
    this.set(r.ok ? { saved: this.state.saved.filter((s) => s.id !== savedId) } : { error: r.message });
  }

  /** Set (or change) a saved biller's reminder; null turns it off. Returns whether it worked. */
  async setReminder(savedId: string, setting: ReminderSetting | null): Promise<boolean> {
    const r = setting ? await this.backend.setReminder(savedId, setting) : await this.backend.clearReminder(savedId);
    if (!r.ok) {
      this.set({ error: r.message });
      return false;
    }
    this.set({ error: null, saved: this.state.saved.map((s) => (s.id === savedId ? r.value : s)) });
    return true;
  }
}

// ---------------------------------------------------------------------------
// Local: in the browser, with the demo providers
// ---------------------------------------------------------------------------

const SAVED_KEY = "billsSaved";
type LocalSaved = { id: string; billerId: string; reference: string; nickname: string | null; reminder?: ReminderSetting };
const REMINDED_KEY = "billsReminded";

export class LocalBills implements BillsBackend {
  readonly mode = "local" as const;
  private readonly providers = new Map<string, { provider: MockProvider; name: string }>();
  private readonly receipts = new LocalReceipts();
  private readonly payments = new Map<string, { tx: Transaction; quoteId: string | null; authId: string | null; billerId: string; reference: string; customerName: string | null }>();
  private counter = 0;
  private routeChecks = 0;

  constructor(
    private readonly storage: Pick<Storage, "getItem" | "setItem"> | null = typeof localStorage === "undefined" ? null : localStorage,
    private readonly now: () => Date = () => new Date(),
    /** FRAUD-001: a pause on sending stops bills too. */
    private readonly safety: LocalSafety | null = null,
  ) {
    for (const config of DEMO_PROVIDERS) {
      const provider = new MockProvider(config);
      for (const account of config.accounts) this.providers.set(account.id, { provider, name: account.displayName });
    }
  }

  private savedList(): LocalSaved[] {
    try {
      const parsed = JSON.parse(this.storage?.getItem(SAVED_KEY) ?? "[]") as unknown;
      return Array.isArray(parsed) ? (parsed as LocalSaved[]) : [];
    } catch {
      return [];
    }
  }

  private savedView(s: LocalSaved): SavedBiller | null {
    const biller = findBiller(s.billerId);
    if (!biller) return null;
    const looked = lookupBill(s.billerId, s.reference);
    return {
      id: s.id,
      billerId: s.billerId,
      billerName: biller.name,
      nickname: s.nickname,
      referenceMasked: maskReference(biller, s.reference),
      customerName: looked.ok ? looked.value.customerName : null,
      reminder: s.reminder ? { ...s.reminder, nextDue: nextDueDate(s.reminder.dueDay, this.now()) } : null,
    };
  }

  private updateSaved(savedId: string, change: (s: LocalSaved) => LocalSaved): BillAnswer<SavedBiller> {
    const list = this.savedList();
    const found = list.find((s) => s.id === savedId);
    if (!found) return { ok: false, error: "not_found", message: "No such saved biller." };
    const next = change(found);
    this.storage?.setItem(SAVED_KEY, JSON.stringify(list.map((s) => (s.id === savedId ? next : s))));
    return { ok: true, value: this.savedView(next)! };
  }

  async setReminder(savedId: string, setting: ReminderSetting): Promise<BillAnswer<SavedBiller>> {
    const checked = checkReminder(setting);
    if (!checked.ok) return { ok: false, error: "invalid_reminder", message: checked.message };
    return this.updateSaved(savedId, (s) => ({ ...s, reminder: { dueDay: setting.dueDay, daysBefore: setting.daysBefore } }));
  }

  async clearReminder(savedId: string): Promise<BillAnswer<SavedBiller>> {
    return this.updateSaved(savedId, ({ reminder: _gone, ...rest }) => rest);
  }

  /**
   * In-browser demo: reminders due today that haven't reminded yet (one per
   * saved biller and due date, remembered on this device), as the server does.
   */
  dueReminders(): Array<{ saved: SavedBiller; dueDate: string }> {
    const sent = new Set<string>((() => {
      try {
        const parsed = JSON.parse(this.storage?.getItem(REMINDED_KEY) ?? "[]") as unknown;
        return Array.isArray(parsed) ? (parsed as string[]) : [];
      } catch {
        return [];
      }
    })());
    const due: Array<{ saved: SavedBiller; dueDate: string }> = [];
    for (const s of this.savedList()) {
      const dueDate = s.reminder ? reminderDue(s.reminder, this.now()) : null;
      const view = this.savedView(s);
      if (!dueDate || !view || sent.has(`${s.id}:${dueDate}`)) continue;
      sent.add(`${s.id}:${dueDate}`);
      due.push({ saved: view, dueDate });
    }
    if (due.length > 0) this.storage?.setItem(REMINDED_KEY, JSON.stringify([...sent]));
    return due;
  }

  async catalogue() {
    const saved = this.savedList().flatMap((s) => this.savedView(s) ?? []);
    return { ok: true as const, value: { billers: DEMO_BILLERS.map(toBillerInfo), saved } };
  }

  async accounts(): Promise<PayFrom[]> {
    const list = await Promise.all(
      DEMO_PROVIDERS.flatMap((p) =>
        p.accounts.map(async (a) => {
          const balance = await this.providers.get(a.id)!.provider.getBalance(a.id);
          return { id: a.id, name: a.displayName, masked: a.number ? maskNumber(a.number) : "", available: balance.ok ? balance.value.available : null };
        }),
      ),
    );
    return orderPayFrom(list, null);
  }

  async lookup(billerId: string, reference: string): Promise<BillAnswer<BillLookupInfo>> {
    const r = lookupBill(billerId, reference);
    return r.ok ? { ok: true, value: { referenceMasked: r.value.referenceMasked, customerName: r.value.customerName, outstanding: r.value.outstanding } } : { ok: false, error: r.error, message: r.message };
  }

  async routes(input: BillTarget): Promise<BillAnswer<Route[]>> {
    const bill = this.resolve(input);
    if (!bill.ok) return bill;
    const { billerId, reference, amount } = bill.value;
    const inputs = await Promise.all(
      [...this.providers.entries()].map(async ([accountId, a]) => {
        this.routeChecks += 1;
        const [balance, quote] = await Promise.all([
          a.provider.getBalance(accountId),
          a.provider.quoteTransaction({ transactionId: `ROUTE-CHECK-${this.routeChecks}`, sourceAccountId: accountId, amount, recipientPhoneE164: "", biller: { billerId, reference } }),
        ]);
        return {
          accountId,
          name: a.name,
          available: balance.ok ? balance.value.available : null,
          quote: quote.ok ? { ok: true as const, fee: quote.value.fee, arrival: quote.value.arrival ?? null } : { ok: false as const, error: quote.error },
          isDefault: false,
        };
      }),
    );
    return { ok: true, value: compareRoutes(inputs, amount) };
  }

  /** The biller, checked reference and amount (shared by routes and prepare). */
  private resolve(input: BillTarget): BillAnswer<{ billerId: string; reference: string; amount: Pesewas; customerName: string | null }> {
    let billerId: string;
    let typed: string;
    if ("savedId" in input) {
      const saved = this.savedList().find((s) => s.id === input.savedId);
      if (!saved) return { ok: false, error: "saved_biller_not_found", message: "No such saved biller." };
      billerId = saved.billerId;
      typed = saved.reference;
    } else {
      billerId = input.billerId;
      typed = input.reference;
    }
    const biller = findBiller(billerId);
    if (!biller) return { ok: false, error: "unknown_biller", message: "That biller isn't available." };
    const looked = lookupBill(billerId, typed);
    if (!looked.ok) return { ok: false, error: looked.error, message: looked.message };
    const amountInput: { amount?: Pesewas; bundleId?: string } = {};
    if (input.amount !== undefined) amountInput.amount = input.amount;
    if (input.bundleId !== undefined) amountInput.bundleId = input.bundleId;
    const amount = billAmount(biller, amountInput);
    if (!amount.ok) return { ok: false, error: amount.error, message: amount.message };
    return { ok: true, value: { billerId, reference: looked.value.reference, amount: amount.amount, customerName: looked.value.customerName } };
  }

  async prepare(input: PrepareBill): Promise<BillAnswer<BillPayment>> {
    if (this.safety?.activePause()) return { ok: false, error: "sending_paused", message: "Sending money is paused. See Safety in Profile." };
    const bill = this.resolve(input);
    if (!bill.ok) return bill;
    const { billerId, reference, amount, customerName } = bill.value;
    const source = this.providers.get(input.sourceAccountId);
    if (!source) return { ok: false, error: "account_not_found", message: "No such account." };

    this.counter += 1;
    let tx = createTransaction(`BILL-TX-${this.counter}`, { amount, fee: null, sourceAccountId: input.sourceAccountId, recipientId: billRecipientId({ billerId, reference }) });
    tx = apply(apply(tx, { type: "start_validation" }), { type: "recipient_verified" });
    const quote = await source.provider.quoteTransaction({ transactionId: tx.id, sourceAccountId: input.sourceAccountId, amount, recipientPhoneE164: "", biller: { billerId, reference } });
    if (!quote.ok) return { ok: false, error: quote.error, message: quote.error === "insufficient_funds" ? `${source.name} doesn't have enough for this and the fee.` : quote.message };
    tx = apply(apply(tx, { type: "fee_quoted", fee: quote.value.fee }), { type: "request_confirmation" });
    this.payments.set(tx.id, { tx, quoteId: quote.value.quoteId, authId: null, billerId, reference, customerName });
    return { ok: true, value: this.view(tx.id) };
  }

  async confirm(payment: BillPayment): Promise<BillAnswer<BillPayment>> {
    const p = this.payments.get(payment.id);
    if (!p?.quoteId) return { ok: false, error: "not_found", message: "This payment can't be confirmed any more. Start again." };
    if (this.safety?.activePause()) return { ok: false, error: "sending_paused", message: "Sending money is paused. See Safety in Profile." };
    const auth = await this.providers.get(p.tx.details.sourceAccountId)!.provider.initiateAuthorisation({ transactionId: p.tx.id, quoteId: p.quoteId });
    if (!auth.ok) return { ok: false, error: auth.error, message: auth.message };
    p.tx = apply(p.tx, { type: "user_confirmed" });
    p.authId = auth.value.authorisationId;
    return { ok: true, value: { ...this.view(p.tx.id), instructions: auth.value.instructions } };
  }

  async submit(payment: BillPayment): Promise<BillAnswer<BillPayment>> {
    const p = this.payments.get(payment.id);
    if (!p?.authId) return { ok: false, error: "not_found", message: "Start the provider's approval first." };
    const result = await this.providers.get(p.tx.details.sourceAccountId)!.provider.submitTransaction(p.tx.id, p.authId);
    if (!result.ok) {
      if (result.error === "authorisation_not_approved") return { ok: true, value: { ...this.view(p.tx.id), waiting: true, instructions: payment.instructions } };
      if (result.error === "authorisation_declined") {
        p.tx = apply(p.tx, { type: "authorisation_declined" });
        return { ok: true, value: this.view(p.tx.id) };
      }
      return { ok: false, error: result.error, message: result.message };
    }
    p.tx = apply(p.tx, { type: "authorisation_approved", authorisationReference: p.authId });
    p.tx = apply(p.tx, { type: "submitted", providerReference: result.value.providerReference });
    p.tx = apply(p.tx, { type: "provider_status", status: result.value.status, providerReference: result.value.providerReference });
    return { ok: true, value: this.view(p.tx.id) };
  }

  async cancel(payment: BillPayment) {
    const p = this.payments.get(payment.id);
    if (!p) return;
    const r = transition(p.tx, { type: "cancel" });
    if (r.ok) p.tx = r.transaction;
  }

  async save(billerId: string, reference: string, nickname?: string): Promise<BillAnswer<SavedBiller>> {
    const looked = lookupBill(billerId, reference);
    if (!looked.ok) return { ok: false, error: looked.error, message: looked.message };
    const list = this.savedList();
    const existing = list.find((s) => s.billerId === billerId && s.reference === looked.value.reference);
    const entry = existing ?? { id: `saved-${Date.now().toString(36)}-${list.length}`, billerId, reference: looked.value.reference, nickname: nickname ?? null };
    if (!existing) this.storage?.setItem(SAVED_KEY, JSON.stringify([...list, entry]));
    return { ok: true, value: this.savedView(entry)! };
  }

  async remove(savedId: string): Promise<BillAnswer<null>> {
    this.storage?.setItem(SAVED_KEY, JSON.stringify(this.savedList().filter((s) => s.id !== savedId)));
    return { ok: true, value: null };
  }

  async approveDemo(payment: BillPayment) {
    const p = this.payments.get(payment.id);
    if (p?.authId) this.providers.get(p.tx.details.sourceAccountId)!.provider.approveAuthorisation(p.authId);
  }

  async declineDemo(payment: BillPayment) {
    const p = this.payments.get(payment.id);
    if (p?.authId) this.providers.get(p.tx.details.sourceAccountId)!.provider.declineAuthorisation(p.authId);
  }

  async receipt(payment: BillPayment): Promise<Receipt | null> {
    const p = this.payments.get(payment.id);
    if (!p || p.tx.status !== "successful") return null;
    const v = this.view(payment.id);
    const source = DEMO_PROVIDERS.flatMap((x) => x.accounts).find((a) => a.id === p.tx.details.sourceAccountId);
    return this.receipts.issue({
      transaction_id: p.tx.id,
      amount_minor: v.amount,
      fee_minor: v.fee,
      from: source ? { name: source.displayName, masked: source.number ? maskNumber(source.number) : "" } : null,
      to: { name: v.customerName, masked: v.referenceMasked, via: v.billerName },
      bill: { biller_name: v.billerName, reference_masked: v.referenceMasked, bundle_label: v.bundleLabel, token: v.token },
      provider_reference: p.tx.providerReference,
      completed_at: completedAt(p.tx.history),
      bank: false,
    });
  }

  private view(id: string): BillPayment {
    const p = this.payments.get(id)!;
    const biller = findBiller(p.billerId)!;
    const fee = p.tx.details.fee ?? pesewas(0);
    return {
      id,
      status: p.tx.status,
      amount: p.tx.details.amount,
      fee,
      total: add(p.tx.details.amount, fee),
      billerName: biller.name,
      customerName: p.customerName,
      referenceMasked: maskReference(biller, p.reference),
      bundleLabel: biller.bundles?.find((x) => x.price === p.tx.details.amount)?.label ?? null,
      token: biller.kind === "prepaid" && p.tx.status === "successful" ? demoToken(id) : null,
      instructions: null,
      waiting: false,
    };
  }
}

function apply(tx: Transaction, event: TransactionEvent): Transaction {
  const result = transition(tx, event);
  if (!result.ok) throw new Error(`Lifecycle refused ${event.type}: ${result.message}`);
  return result.transaction;
}
