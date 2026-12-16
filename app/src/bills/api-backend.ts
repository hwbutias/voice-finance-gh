/** Bills through the development API server (data saved in its database). */

import type { TransactionStatus } from "../../../src/lifecycle.js";
import { pesewas } from "../../../src/money.js";
import type { Receipt } from "../../../src/receipts.js";
import { ApiClient, type ApiAnswer, type Fetch } from "../api/client";
import type { ReminderSetting } from "../../../src/reminders.js";
import type { Route } from "../../../src/routing.js";
import { toRoute, type RouteRow } from "../api/routes";
import { orderPayFrom, type BillAnswer, type BillTarget, type BillerInfo, type BillLookupInfo, type BillPayment, type BillsBackend, type PayFrom, type PrepareBill, type SavedBiller } from "./store";

type BillerRow = {
  id: string;
  name: string;
  category: BillerInfo["category"];
  kind: BillerInfo["kind"];
  reference: string;
  reference_label: string;
  min_minor: number;
  max_minor: number;
  bundles: { id: string; label: string; price_minor: number }[] | null;
  demo_reference: string | null;
};
type SavedRow = {
  id: string;
  biller_id: string;
  biller_name: string;
  nickname: string | null;
  reference_masked: string;
  customer_name: string | null;
  reminder?: { due_day: number; days_before: number; next_due: string } | null;
};
type TxView = {
  id: string;
  status: TransactionStatus;
  amount_minor: number;
  fee_minor: number | null;
  total_minor: number | null;
  instructions?: string | null;
  waiting_for_approval?: boolean;
  bill?: { biller_name: string; customer_name: string | null; reference_masked: string | null; bundle: { label: string } | null; token: { value: string } | null };
};

const toSaved = (s: SavedRow): SavedBiller => ({
  id: s.id,
  billerId: s.biller_id,
  billerName: s.biller_name,
  nickname: s.nickname,
  referenceMasked: s.reference_masked,
  customerName: s.customer_name,
  reminder: s.reminder ? { dueDay: s.reminder.due_day, daysBefore: s.reminder.days_before, nextDue: s.reminder.next_due } : null,
});

const toPayment = (v: TxView, instructions: string | null = null): BillPayment => ({
  id: v.id,
  status: v.status,
  amount: pesewas(v.amount_minor),
  fee: pesewas(v.fee_minor ?? 0),
  total: pesewas(v.total_minor ?? v.amount_minor),
  billerName: v.bill?.biller_name ?? "",
  customerName: v.bill?.customer_name ?? null,
  referenceMasked: v.bill?.reference_masked ?? "",
  bundleLabel: v.bill?.bundle?.label ?? null,
  token: v.bill?.token?.value ?? null,
  instructions: v.instructions ?? instructions,
  waiting: v.waiting_for_approval === true,
});

const fail = (r: Extract<ApiAnswer<unknown>, { ok: false }>) => ({ ok: false as const, error: r.error, message: r.message });

export class ApiBills implements BillsBackend {
  readonly mode = "api" as const;
  private readonly client: ApiClient;

  constructor(options: { baseUrl?: string; headers?: Record<string, string>; fetch?: Fetch } = {}) {
    this.client = new ApiClient(options.baseUrl ?? "/api", options.headers ?? {}, options.fetch);
  }

  async receipt(payment: BillPayment): Promise<Receipt | null> {
    const r = await this.client.call<Receipt>("GET", `/transactions/${payment.id}/receipt`);
    return r.ok ? r.body : null;
  }

  async catalogue(): Promise<BillAnswer<{ billers: BillerInfo[]; saved: SavedBiller[] }>> {
    const r = await this.client.call<{ billers: BillerRow[]; saved: SavedRow[] }>("GET", "/bills/billers");
    if (!r.ok) return fail(r);
    return {
      ok: true,
      value: {
        billers: r.body.billers.map((b) => ({
          id: b.id,
          name: b.name,
          category: b.category,
          kind: b.kind,
          referenceLabel: b.reference_label,
          isPhone: b.reference === "phone_number",
          min: pesewas(b.min_minor),
          max: pesewas(b.max_minor),
          bundles: b.bundles?.map((x) => ({ id: x.id, label: x.label, price: pesewas(x.price_minor) })) ?? null,
          demoReference: b.demo_reference,
        })),
        saved: r.body.saved.map(toSaved),
      },
    };
  }

  async accounts(): Promise<PayFrom[]> {
    const [list, balances] = await Promise.all([
      this.client.call<{ accounts: { id: string; name: string; masked: string }[]; default_account_id: string | null }>("GET", "/accounts"),
      this.client.call<{ accounts: { account_id: string; status: string; available_minor?: number }[] }>("GET", "/balances"),
    ]);
    if (!list.ok) return [];
    const available = new Map(balances.ok ? balances.body.accounts.map((b) => [b.account_id, b.status === "available" && typeof b.available_minor === "number" ? pesewas(b.available_minor) : null]) : []);
    // Preselected unless the user chooses another: the default, else the one with the most money.
    return orderPayFrom(
      list.body.accounts.map((a) => ({ id: a.id, name: a.name, masked: a.masked, available: available.get(a.id) ?? null })),
      list.body.default_account_id,
    );
  }

  async lookup(billerId: string, reference: string): Promise<BillAnswer<BillLookupInfo>> {
    const r = await this.client.call<{ reference_masked: string; customer_name: string | null; outstanding_minor: number | null }>("POST", "/bills/lookup", { biller_id: billerId, reference });
    if (!r.ok) return fail(r);
    return { ok: true, value: { referenceMasked: r.body.reference_masked, customerName: r.body.customer_name, outstanding: r.body.outstanding_minor === null ? null : pesewas(r.body.outstanding_minor) } };
  }

  async routes(input: BillTarget): Promise<BillAnswer<Route[]>> {
    const r = await this.client.call<{ routes: RouteRow[] }>("POST", "/bills/routes", billBody(input));
    return r.ok ? { ok: true, value: r.body.routes.map(toRoute) } : fail(r);
  }

  async prepare(input: PrepareBill): Promise<BillAnswer<BillPayment>> {
    const body: Record<string, unknown> = { source_account_id: input.sourceAccountId, ...billBody(input) };
    const r = await this.client.call<TxView>("POST", "/bills/prepare", body, { "Idempotency-Key": crypto.randomUUID() });
    return r.ok ? { ok: true, value: toPayment(r.body) } : fail(r);
  }

  async confirm(payment: BillPayment): Promise<BillAnswer<BillPayment>> {
    const confirmed = await this.client.call<TxView>("POST", `/transactions/${payment.id}/confirm`, { amount_minor: payment.amount, fee_minor: payment.fee });
    if (!confirmed.ok) return fail(confirmed);
    const auth = await this.client.call<TxView>("POST", `/transactions/${payment.id}/authorise`);
    return auth.ok ? { ok: true, value: toPayment(auth.body) } : fail(auth);
  }

  async submit(payment: BillPayment): Promise<BillAnswer<BillPayment>> {
    const r = await this.client.call<TxView>("POST", `/transactions/${payment.id}/submit`);
    return r.ok ? { ok: true, value: toPayment(r.body, payment.instructions) } : fail(r);
  }

  async cancel(payment: BillPayment) {
    await this.client.call("POST", `/transactions/${payment.id}/cancel`);
  }

  async save(billerId: string, reference: string, nickname?: string): Promise<BillAnswer<SavedBiller>> {
    const r = await this.client.call<{ saved: SavedRow }>("POST", "/bills/saved", { biller_id: billerId, reference, ...(nickname ? { nickname } : {}) });
    return r.ok ? { ok: true, value: toSaved(r.body.saved) } : fail(r);
  }

  async remove(savedId: string): Promise<BillAnswer<null>> {
    const r = await this.client.call("DELETE", `/bills/saved/${savedId}`);
    return r.ok ? { ok: true, value: null } : fail(r);
  }

  async setReminder(savedId: string, setting: ReminderSetting): Promise<BillAnswer<SavedBiller>> {
    const r = await this.client.call<{ saved: SavedRow }>("PUT", `/bills/saved/${savedId}/reminder`, { due_day: setting.dueDay, days_before: setting.daysBefore });
    return r.ok ? { ok: true, value: toSaved(r.body.saved) } : fail(r);
  }

  async clearReminder(savedId: string): Promise<BillAnswer<SavedBiller>> {
    const r = await this.client.call<{ saved: SavedRow }>("DELETE", `/bills/saved/${savedId}/reminder`);
    return r.ok ? { ok: true, value: toSaved(r.body.saved) } : fail(r);
  }

  async approveDemo(payment: BillPayment) {
    await this.client.call("POST", `/dev/transactions/${payment.id}/approve`);
  }

  async declineDemo(payment: BillPayment) {
    await this.client.call("POST", `/dev/transactions/${payment.id}/decline`);
  }
}

/** The bill part of a request body: which bill, and how much. */
function billBody(input: BillTarget): Record<string, unknown> {
  const body: Record<string, unknown> = "savedId" in input ? { saved_biller_id: input.savedId } : { biller_id: input.billerId, reference: input.reference };
  if (input.amount !== undefined) body.amount_minor = input.amount;
  if (input.bundleId !== undefined) body.bundle_id = input.bundleId;
  return body;
}
