/**
 * Cash with an agent, customer side (PRD §16, CASH-001).
 *
 *   Withdraw (cash-out): wallet, amount, agent → check the agent → fee shown →
 *   confirm → approve on the provider's own prompt → the provider confirms →
 *   only then does the agent hand over the cash → receipt.
 *   Deposit (cash-in): wallet, amount, agent → check the agent → confirm →
 *   give the agent the cash → the agent sends it from their phone → it arrives
 *   → receipt. The user approves nothing for a deposit; no PIN is ever asked.
 *
 * Two backends with the same shape: LocalCash (in the browser, simulated
 * providers) and ApiCash (the dev API server). Agents are FICTIONAL.
 */

import type { LocalSafety } from "../safety/store";
import { agentsFor, checkCash, customerReference, findAgent, NETWORK_NAMES, NETWORK_OF_PROVIDER, verifyAgent, type CashKind, type CashNetwork } from "../../../src/cash.js";
import { createTransaction, transition, type ProviderStatus, type Transaction, type TransactionEvent, type TransactionStatus } from "../../../src/lifecycle.js";
import { add, pesewas, type Pesewas } from "../../../src/money.js";
import type { Receipt } from "../../../src/receipts.js";
import { DEMO_PROVIDERS } from "../../../src/provider/demo-data.js";
import { MockProvider } from "../../../src/provider/mock.js";
import { maskNumber } from "../accounts/store";
import { ApiClient, type Fetch } from "../api/client";
import { completedAt, LocalReceipts } from "../receipts/local";

export type CashAgentInfo = { code: string; name: string; area: string; networks: CashNetwork[] };
/** A wallet the user can use with an agent; network null means it can't be (a bank account). */
export type CashAccount = { id: string; name: string; masked: string; available: Pesewas | null; network: CashNetwork | null };

export type CashPayment = {
  id: string;
  kind: CashKind;
  status: TransactionStatus;
  amount: Pesewas;
  fee: Pesewas;
  total: Pesewas;
  agentCode: string;
  agentName: string;
  agentArea: string;
  /** The wallet's network name, e.g. "MTN MoMo". */
  network: string;
  /** CASH-06: the customer's reference to quote to the agent, and the network's once sent. */
  customerReference: string;
  providerReference: string | null;
  /** Cash-out: the provider confirmed, so the agent may hand over the cash now. */
  releaseCash: boolean;
  /** Cash-in: the money arrived in the wallet. */
  depositReceived: boolean;
  instructions: string | null;
  /** True when the provider still waits for the user's approval. */
  waiting: boolean;
};

export type CashAnswer<T> = { ok: true; value: T } | { ok: false; error: string; message: string };
export type ReportReason = "cash_not_given" | "money_not_arrived" | "charged_but_failed" | "wrong_amount" | "other";

export interface CashBackend {
  readonly mode: "local" | "api";
  agents(network: CashNetwork | null): Promise<CashAgentInfo[]>;
  verifyAgent(code: string): Promise<CashAnswer<CashAgentInfo>>;
  accounts(): Promise<CashAccount[]>;
  prepare(input: { kind: CashKind; accountId: string; agentCode: string; amount: Pesewas }): Promise<CashAnswer<CashPayment>>;
  /** Cash-out: confirm and start the provider's prompt. Cash-in: confirm; the agent sends it. */
  confirm(payment: CashPayment): Promise<CashAnswer<CashPayment>>;
  /** Cash-out, after the user approved on the provider's prompt. */
  submit(payment: CashPayment): Promise<CashAnswer<CashPayment>>;
  /** Ask the provider again (CASH-04). */
  refresh(payment: CashPayment): Promise<CashAnswer<CashPayment>>;
  cancel(payment: CashPayment): Promise<void>;
  receipt(payment: CashPayment): Promise<Receipt | null>;
  /** CASH-05: report a problem; a person follows it up. */
  report(payment: CashPayment, reason: ReportReason, note: string): Promise<CashAnswer<{ caseId: string }>>;
  // ---- demo controls: stand in for the user on the provider's prompt, and for the agent ----
  approveDemo(payment: CashPayment): Promise<void>;
  declineDemo(payment: CashPayment): Promise<void>;
  agentSendsDemo(payment: CashPayment): Promise<void>;
}

const toInfo = (a: { code: string; name: string; area: string; networks: readonly CashNetwork[] }): CashAgentInfo => ({ code: a.code, name: a.name, area: a.area, networks: [...a.networks] });

export const STILL_WAITING_CASH = "Still waiting for your approval on the provider's prompt.";
const LOOKS_LIKE_SECRET = /\b\d{4,6}\b/;

// ---------------------------------------------------------------------------
// In the browser
// ---------------------------------------------------------------------------

type LocalEntry = { tx: Transaction; kind: CashKind; agentCode: string; quoteId: string | null; authId: string | null };

export class LocalCash implements CashBackend {
  readonly mode = "local" as const;
  private readonly providers = new Map<string, { provider: MockProvider; providerId: string; name: string; number: string }>();
  private readonly payments = new Map<string, LocalEntry>();
  private readonly receipts = new LocalReceipts();
  private counter = 0;

  /** FRAUD-001: a pause on sending stops cash withdrawals (not deposits). */
  constructor(private readonly safety: LocalSafety | null = null) {
    for (const config of DEMO_PROVIDERS) {
      const provider = new MockProvider(config);
      for (const a of config.accounts) this.providers.set(a.id, { provider, providerId: config.providerId, name: a.displayName, number: a.number ?? "" });
    }
  }

  async agents(network: CashNetwork | null) {
    return agentsFor(network).map(toInfo);
  }

  async verifyAgent(code: string): Promise<CashAnswer<CashAgentInfo>> {
    const r = verifyAgent(code);
    return r.ok ? { ok: true, value: toInfo(r.value) } : r;
  }

  async accounts(): Promise<CashAccount[]> {
    return Promise.all(
      [...this.providers.entries()].map(async ([id, p]) => {
        const balance = await p.provider.getBalance(id);
        return { id, name: p.name, masked: p.number ? maskNumber(p.number) : "", available: balance.ok ? balance.value.available : null, network: NETWORK_OF_PROVIDER[p.providerId] ?? null };
      }),
    );
  }

  async prepare(input: { kind: CashKind; accountId: string; agentCode: string; amount: Pesewas }): Promise<CashAnswer<CashPayment>> {
    if (input.kind === "cash_out" && this.safety?.activePause()) return { ok: false, error: "sending_paused", message: "Sending money is paused. See Safety in Profile." };
    const source = this.providers.get(input.accountId);
    if (!source) return { ok: false, error: "account_not_found", message: "No such account." };
    const checked = checkCash({ kind: input.kind, agentCode: input.agentCode, providerId: source.providerId, amount: input.amount });
    if (!checked.ok) return checked;
    this.counter += 1;
    const agentCode = checked.value.agent.code;
    let tx = createTransaction(`CASH-TX-${this.counter}`, { amount: input.amount, fee: null, sourceAccountId: input.accountId, recipientId: `cash:${input.kind}:${agentCode}` });
    tx = apply(apply(tx, { type: "start_validation" }), { type: "recipient_verified" });
    let quoteId: string | null = null;
    let fee = pesewas(0);
    if (input.kind === "cash_out") {
      const quote = await source.provider.quoteTransaction({ transactionId: tx.id, sourceAccountId: input.accountId, amount: input.amount, recipientPhoneE164: "", cashAgent: { agentCode } });
      if (!quote.ok) return { ok: false, error: quote.error, message: quote.error === "insufficient_funds" ? `${source.name} doesn't have enough for this and the fee.` : quote.message };
      quoteId = quote.value.quoteId;
      fee = quote.value.fee;
    }
    tx = apply(apply(tx, { type: "fee_quoted", fee }), { type: "request_confirmation" });
    this.payments.set(tx.id, { tx, kind: input.kind, agentCode, quoteId, authId: null });
    return { ok: true, value: this.view(tx.id) };
  }

  async confirm(payment: CashPayment): Promise<CashAnswer<CashPayment>> {
    const p = this.payments.get(payment.id);
    if (!p) return { ok: false, error: "not_found", message: "This can't be confirmed any more. Start again." };
    if (p.kind === "cash_in") {
      p.tx = apply(p.tx, { type: "user_confirmed" });
      return { ok: true, value: this.view(p.tx.id) };
    }
    if (!p.quoteId) return { ok: false, error: "not_found", message: "This can't be confirmed any more. Start again." };
    const auth = await this.providers.get(p.tx.details.sourceAccountId)!.provider.initiateAuthorisation({ transactionId: p.tx.id, quoteId: p.quoteId });
    if (!auth.ok) return { ok: false, error: auth.error, message: auth.message };
    p.tx = apply(p.tx, { type: "user_confirmed" });
    p.authId = auth.value.authorisationId;
    return { ok: true, value: { ...this.view(p.tx.id), instructions: auth.value.instructions } };
  }

  async submit(payment: CashPayment): Promise<CashAnswer<CashPayment>> {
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
    this.record(p, p.authId, result.value.providerReference, result.value.status);
    return { ok: true, value: this.view(p.tx.id) };
  }

  async refresh(payment: CashPayment): Promise<CashAnswer<CashPayment>> {
    const p = this.payments.get(payment.id);
    if (!p) return { ok: false, error: "not_found", message: "No such payment." };
    const reference = p.tx.providerReference;
    if (reference && ["submitted", "processing", "pending", "unknown"].includes(p.tx.status)) {
      const status = await this.providers.get(p.tx.details.sourceAccountId)!.provider.getTransactionStatus(reference);
      if (status.ok && status.value.status !== p.tx.status) p.tx = apply(p.tx, { type: "provider_status", status: status.value.status, providerReference: reference });
    }
    return { ok: true, value: this.view(p.tx.id) };
  }

  async cancel(payment: CashPayment) {
    const p = this.payments.get(payment.id);
    const r = p ? transition(p.tx, { type: "cancel" }) : null;
    if (p && r?.ok) p.tx = r.transaction;
  }

  async receipt(payment: CashPayment): Promise<Receipt | null> {
    const p = this.payments.get(payment.id);
    if (!p || p.tx.status !== "successful") return null;
    const v = this.view(p.tx.id);
    const account = this.providers.get(p.tx.details.sourceAccountId)!;
    return this.receipts.issue({
      transaction_id: p.tx.id,
      amount_minor: v.amount,
      fee_minor: v.fee,
      from: { name: account.name, masked: account.number ? maskNumber(account.number) : "" },
      to: { name: v.agentName, masked: null, via: v.network },
      bill: null,
      provider_reference: p.tx.providerReference,
      cash: { kind: p.kind, agent_code: v.agentCode, agent_name: v.agentName, agent_area: v.agentArea, customer_reference: v.customerReference },
      completed_at: completedAt(p.tx.history),
      bank: false,
    });
  }

  async report(payment: CashPayment, _reason: ReportReason, note: string): Promise<CashAnswer<{ caseId: string }>> {
    if (LOOKS_LIKE_SECRET.test(note) && /\b(pin|code|otp|password)\b/i.test(note)) return { ok: false, error: "looks_like_secret", message: "Please don't write a PIN, password or code here. We never need it." };
    return { ok: true, value: { caseId: `CASE-DEMO-${payment.id.replace(/\D/g, "").padStart(4, "0")}` } };
  }

  async approveDemo(payment: CashPayment) {
    const p = this.payments.get(payment.id);
    if (p?.authId) this.providers.get(p.tx.details.sourceAccountId)!.provider.approveAuthorisation(p.authId);
  }

  async declineDemo(payment: CashPayment) {
    const p = this.payments.get(payment.id);
    if (p?.authId) this.providers.get(p.tx.details.sourceAccountId)!.provider.declineAuthorisation(p.authId);
  }

  async agentSendsDemo(payment: CashPayment) {
    const p = this.payments.get(payment.id);
    if (!p || p.kind !== "cash_in" || p.tx.status !== "awaiting_authentication") return;
    const sent = this.providers.get(p.tx.details.sourceAccountId)!.provider.agentDeposit(p.tx.id, p.tx.details.sourceAccountId, p.tx.details.amount);
    this.record(p, `AGENT-${p.agentCode}`, sent.providerReference, sent.status);
  }

  private record(p: LocalEntry, authorisationReference: string, providerReference: string, status: ProviderStatus) {
    p.tx = apply(p.tx, { type: "authorisation_approved", authorisationReference });
    p.tx = apply(p.tx, { type: "submitted", providerReference });
    p.tx = apply(p.tx, { type: "provider_status", status, providerReference });
  }

  private view(id: string): CashPayment {
    const p = this.payments.get(id)!;
    const agent = findAgent(p.agentCode)!;
    const account = this.providers.get(p.tx.details.sourceAccountId)!;
    const fee = p.tx.details.fee ?? pesewas(0);
    const network = NETWORK_OF_PROVIDER[account.providerId];
    return {
      id,
      kind: p.kind,
      status: p.tx.status,
      amount: p.tx.details.amount,
      fee,
      total: add(p.tx.details.amount, fee),
      agentCode: agent.code,
      agentName: agent.name,
      agentArea: agent.area,
      network: network ? NETWORK_NAMES[network] : account.name,
      customerReference: customerReference(p.kind, id),
      providerReference: p.tx.providerReference,
      releaseCash: p.kind === "cash_out" && p.tx.status === "successful",
      depositReceived: p.kind === "cash_in" && p.tx.status === "successful",
      instructions: null,
      waiting: false,
    };
  }
}

function apply(tx: Transaction, event: TransactionEvent): Transaction {
  const r = transition(tx, event);
  if (!r.ok) throw new Error(`Lifecycle refused ${event.type}: ${r.message}`);
  return r.transaction;
}

// ---------------------------------------------------------------------------
// Through the dev API server
// ---------------------------------------------------------------------------

type TxView = {
  id: string;
  status: TransactionStatus;
  amount_minor: number;
  fee_minor: number | null;
  total_minor: number | null;
  provider_reference: string | null;
  recipient: { network: string | null };
  instructions?: string | null;
  waiting_for_approval?: boolean;
  cash?: { kind: CashKind; agent_code: string; agent_name: string; agent_area: string; customer_reference: string; release_cash: boolean; deposit_received: boolean };
};

const toPayment = (v: TxView, instructions: string | null = null): CashPayment => ({
  id: v.id,
  kind: v.cash?.kind ?? "cash_out",
  status: v.status,
  amount: pesewas(v.amount_minor),
  fee: pesewas(v.fee_minor ?? 0),
  total: pesewas(v.total_minor ?? v.amount_minor),
  agentCode: v.cash?.agent_code ?? "",
  agentName: v.cash?.agent_name ?? "",
  agentArea: v.cash?.agent_area ?? "",
  network: v.recipient.network ?? "",
  customerReference: v.cash?.customer_reference ?? "",
  providerReference: v.provider_reference,
  releaseCash: v.cash?.release_cash === true,
  depositReceived: v.cash?.deposit_received === true,
  instructions: v.instructions ?? instructions,
  waiting: v.waiting_for_approval === true,
});

export class ApiCash implements CashBackend {
  readonly mode = "api" as const;
  private readonly client: ApiClient;

  constructor(options: { baseUrl?: string; headers?: Record<string, string>; fetch?: Fetch } = {}) {
    this.client = new ApiClient(options.baseUrl ?? "/api", options.headers ?? {}, options.fetch);
  }

  async agents(network: CashNetwork | null) {
    const r = await this.client.call<{ agents: CashAgentInfo[] }>("GET", `/cash/agents${network ? `?network=${network}` : ""}`);
    return r.ok ? r.body.agents.map(toInfo) : [];
  }

  async verifyAgent(code: string): Promise<CashAnswer<CashAgentInfo>> {
    const r = await this.client.call<CashAgentInfo>("POST", "/cash/agents/verify", { agent_code: code });
    return r.ok ? { ok: true, value: toInfo(r.body) } : { ok: false, error: r.error, message: r.message };
  }

  async accounts(): Promise<CashAccount[]> {
    const [list, balances] = await Promise.all([
      this.client.call<{ accounts: Array<{ id: string; name: string; provider_id: string; masked: string }> }>("GET", "/accounts"),
      this.client.call<{ accounts: Array<{ account_id: string; available_minor?: number }> }>("GET", "/balances"),
    ]);
    if (!list.ok) return [];
    const available = new Map(balances.ok ? balances.body.accounts.map((a) => [a.account_id, typeof a.available_minor === "number" ? pesewas(a.available_minor) : null]) : []);
    return list.body.accounts.map((a) => ({ id: a.id, name: a.name, masked: a.masked, available: available.get(a.id) ?? null, network: NETWORK_OF_PROVIDER[a.provider_id] ?? null }));
  }

  async prepare(input: { kind: CashKind; accountId: string; agentCode: string; amount: Pesewas }): Promise<CashAnswer<CashPayment>> {
    const r = await this.client.call<TxView>(
      "POST",
      "/cash/prepare",
      { kind: input.kind, account_id: input.accountId, agent_code: input.agentCode, amount_minor: input.amount },
      { "Idempotency-Key": crypto.randomUUID() },
    );
    return r.ok ? { ok: true, value: toPayment(r.body) } : { ok: false, error: r.error, message: r.message };
  }

  async confirm(payment: CashPayment): Promise<CashAnswer<CashPayment>> {
    const confirmed = await this.client.call<TxView>("POST", `/transactions/${payment.id}/confirm`, { amount_minor: payment.amount, fee_minor: payment.fee });
    if (!confirmed.ok) return { ok: false, error: confirmed.error, message: confirmed.message };
    if (payment.kind === "cash_in") return { ok: true, value: toPayment(confirmed.body) };
    const auth = await this.client.call<TxView>("POST", `/transactions/${payment.id}/authorise`);
    return auth.ok ? { ok: true, value: toPayment(auth.body) } : { ok: false, error: auth.error, message: auth.message };
  }

  async submit(payment: CashPayment): Promise<CashAnswer<CashPayment>> {
    const r = await this.client.call<TxView>("POST", `/transactions/${payment.id}/submit`);
    return r.ok ? { ok: true, value: toPayment(r.body, payment.instructions) } : { ok: false, error: r.error, message: r.message };
  }

  async refresh(payment: CashPayment): Promise<CashAnswer<CashPayment>> {
    const r = await this.client.call<TxView>("GET", `/transactions/${payment.id}/status`);
    return r.ok ? { ok: true, value: toPayment(r.body) } : { ok: false, error: r.error, message: r.message };
  }

  async cancel(payment: CashPayment) {
    await this.client.call("POST", `/transactions/${payment.id}/cancel`);
  }

  async receipt(payment: CashPayment): Promise<Receipt | null> {
    const r = await this.client.call<Receipt>("GET", `/transactions/${payment.id}/receipt`);
    return r.ok ? r.body : null;
  }

  async report(payment: CashPayment, reason: ReportReason, note: string): Promise<CashAnswer<{ caseId: string }>> {
    const r = await this.client.call<{ case_id: string }>("POST", `/transactions/${payment.id}/report`, { reason, ...(note.trim() ? { note: note.trim() } : {}) });
    return r.ok ? { ok: true, value: { caseId: r.body.case_id } } : { ok: false, error: r.error, message: r.message };
  }

  async approveDemo(payment: CashPayment) {
    await this.client.call("POST", `/dev/transactions/${payment.id}/approve`);
  }

  async declineDemo(payment: CashPayment) {
    await this.client.call("POST", `/dev/transactions/${payment.id}/decline`);
  }

  async agentSendsDemo(payment: CashPayment) {
    await this.client.call("POST", `/dev/cash/${payment.id}/agent-sends`);
  }
}

// ---------------------------------------------------------------------------
// The steps
// ---------------------------------------------------------------------------

export type CashStep = "start" | "confirm" | "approve" | "done";

export type CashState = {
  loaded: boolean;
  step: CashStep;
  kind: CashKind;
  accounts: CashAccount[];
  accountId: string | null;
  /** Authorised agents for the chosen wallet's network (CASH-05). */
  nearby: CashAgentInfo[];
  agentCode: string;
  /** Set once the code was checked (CASH-02). */
  agent: CashAgentInfo | null;
  prefillAmount: Pesewas | null;
  payment: CashPayment | null;
  caseId: string | null;
  busy: boolean;
  error: string | null;
};

const EMPTY: CashState = {
  loaded: false,
  step: "start",
  kind: "cash_out",
  accounts: [],
  accountId: null,
  nearby: [],
  agentCode: "",
  agent: null,
  prefillAmount: null,
  payment: null,
  caseId: null,
  busy: false,
  error: null,
};

/** What the assistant understood ("withdraw 100 cedis", "deposit 50 cedis"). */
export type CashPrefill = { kind: CashKind; amount: Pesewas | null };

export class CashFlow {
  private state: CashState = EMPTY;
  private readonly listeners = new Set<() => void>();
  private pendingPrefill: CashPrefill | null = null;

  constructor(readonly backend: CashBackend) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  getState = () => this.state;
  private set(change: Partial<CashState>) {
    this.state = { ...this.state, ...change };
    for (const l of this.listeners) l();
  }

  /** Applied by every load() until the user starts over. */
  prefill(request: CashPrefill) {
    this.pendingPrefill = request;
  }

  async load() {
    const accounts = await this.backend.accounts().catch(() => []);
    // Wallets first, most money first: a bank account can't be used with an agent.
    const wallets = accounts.filter((a) => a.network !== null).sort((a, b) => (b.available ?? -1) - (a.available ?? -1));
    const ordered = [...wallets, ...accounts.filter((a) => a.network === null)];
    const prefill = this.pendingPrefill;
    this.set({ ...EMPTY, loaded: true, accounts: ordered, kind: prefill?.kind ?? "cash_out", prefillAmount: prefill?.amount ?? null });
    if (wallets[0]) await this.chooseAccount(wallets[0].id);
  }

  setKind(kind: CashKind) {
    this.set({ kind, error: null });
  }

  async chooseAccount(accountId: string) {
    const account = this.state.accounts.find((a) => a.id === accountId);
    this.set({ accountId, error: null, nearby: [] });
    if (account?.network) this.set({ nearby: await this.backend.agents(account.network) });
  }

  setAgentCode(code: string) {
    this.set({ agentCode: code, agent: null, error: null });
  }

  /** CASH-02: is this an authorised agent? */
  async checkAgent(code = this.state.agentCode): Promise<boolean> {
    this.set({ agentCode: code, busy: true, error: null });
    const r = await this.backend.verifyAgent(code);
    this.set(r.ok ? { busy: false, agent: r.value } : { busy: false, agent: null, error: r.message });
    return r.ok;
  }

  async prepare(amount: Pesewas): Promise<boolean> {
    const { accountId, agent, kind } = this.state;
    if (!accountId || !agent) return false;
    this.set({ busy: true, error: null });
    const r = await this.backend.prepare({ kind, accountId, agentCode: agent.code, amount });
    this.set(r.ok ? { busy: false, step: "confirm", payment: r.value } : { busy: false, error: r.message });
    return r.ok;
  }

  /** "Change details": cancels the unsent request. */
  async edit() {
    const p = this.state.payment;
    if (p) await this.backend.cancel(p);
    this.set({ step: "start", payment: null, error: null });
  }

  async confirm(): Promise<boolean> {
    const p = this.state.payment;
    if (!p) return false;
    this.set({ busy: true, error: null });
    const r = await this.backend.confirm(p);
    this.set(r.ok ? { busy: false, step: "approve", payment: r.value } : { busy: false, error: r.message });
    return r.ok;
  }

  /** Cash-out, after approving on the provider's prompt. */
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
      this.set({ busy: false, payment: r.value, error: STILL_WAITING_CASH });
      return false;
    }
    this.set({ busy: false, step: "done", payment: r.value });
    return true;
  }

  /** Cash-in: check whether the agent has sent it yet; cash-out: whether a pending one settled. */
  async refresh(): Promise<boolean> {
    const p = this.state.payment;
    if (!p) return false;
    this.set({ busy: true, error: null });
    const r = await this.backend.refresh(p);
    if (!r.ok) {
      this.set({ busy: false, error: r.message });
      return false;
    }
    const sent = r.value.status !== "awaiting_authentication";
    this.set({ busy: false, payment: r.value, ...(sent ? { step: "done" as const } : {}) });
    return sent;
  }

  async cancel() {
    const p = this.state.payment;
    if (p) await this.backend.cancel(p);
    await this.restart();
  }

  async restart() {
    this.pendingPrefill = null;
    await this.load();
  }

  receipt() {
    const p = this.state.payment;
    return p ? this.backend.receipt(p) : Promise.resolve(null);
  }

  async report(reason: ReportReason, note: string): Promise<boolean> {
    const p = this.state.payment;
    if (!p) return false;
    const r = await this.backend.report(p, reason, note);
    this.set(r.ok ? { caseId: r.value.caseId, error: null } : { error: r.message });
    return r.ok;
  }
}
