/**
 * Connected accounts kept on the development API server (see
 * src/server/accounts.ts). Same shape as the in-browser store, so the screen
 * doesn't change. The provider's approval is simulated by the dev-only
 * /dev/account-links/:id/approve route.
 */

import { pesewas } from "../../../src/money.js";
import type { ProviderKind } from "../../../src/provider/types.js";
import { ApiClient, type ApiAnswer } from "../api/client";
import type { DemoAccount } from "../demo";
import { Observable, STILL_WAITING, type AccountItem, type AccountsBackend, type AccountsState, type ConnectionStatus } from "./store";

type AccountView = {
  id: string;
  name: string;
  nickname: string | null;
  provider_id: string;
  provider_name: string;
  kind: ProviderKind;
  masked: string;
  status: ConnectionStatus;
  is_default: boolean;
  purpose: "personal" | "business";
};
type LinkView = { id: string; status: "waiting" | "approved" | "declined" | "finished"; masked: string; reconnects: string | null; provider_name?: string; instructions?: string; ownership_on_each_payment?: boolean };
type BalancesView = {
  accounts: Array<{ account_id: string; name: string; status: "available" | "unavailable"; available_minor?: number; as_of?: string; reason?: string }>;
};

const toItem = (a: AccountView): AccountItem => ({
  id: a.id,
  name: a.name,
  nickname: a.nickname,
  providerId: a.provider_id,
  providerName: a.provider_name,
  kind: a.kind,
  masked: a.masked,
  status: a.status,
  isDefault: a.is_default,
  purpose: a.purpose,
});

export class ApiAccountsStore extends Observable implements AccountsBackend {
  constructor(private readonly client = new ApiClient()) {
    super();
  }

  private fail(answer: Extract<ApiAnswer<unknown>, { ok: false }>, change: Partial<AccountsState> = {}) {
    this.set({ error: answer.message, notice: null, ...change });
  }

  async load(change: Partial<AccountsState> = {}) {
    const r = await this.client.call<{ accounts: AccountView[]; providers: Array<{ id: string; name: string; kind: ProviderKind }> }>("GET", "/accounts/manage");
    if (!r.ok) return this.fail(r);
    // A good answer clears an earlier failure (e.g. a load before this phone signed in).
    this.set({ loaded: true, accounts: r.body.accounts.map(toItem), providers: r.body.providers, error: null, ...change });
  }

  private started(r: ApiAnswer<{ link: LinkView }>) {
    if (!r.ok) return this.fail(r);
    const link = r.body.link;
    this.set({
      error: null,
      notice: null,
      // Some providers answer at once (MTN checks the number; each payment is approved on the phone).
      pending: {
        id: link.id,
        providerName: link.provider_name ?? "",
        masked: link.masked,
        reconnects: link.reconnects,
        status: link.status === "approved" || link.status === "declined" ? link.status : "waiting",
        instructions: link.instructions ?? "",
        ownershipOnEachPayment: link.ownership_on_each_payment === true,
      },
    });
  }

  async startLink(providerId: string, accountNumber: string) {
    this.started(await this.client.call<{ link: LinkView }>("POST", "/accounts/link", { provider_id: providerId, account_number: accountNumber }));
  }

  async reconnect(accountId: string) {
    this.started(await this.client.call<{ link: LinkView }>("POST", `/accounts/${encodeURIComponent(accountId)}/reconnect`));
  }

  async checkLink() {
    const pending = this.state.pending;
    if (!pending) return;
    const r = await this.client.call<{ link: LinkView }>("GET", `/accounts/links/${pending.id}`);
    if (!r.ok) return this.fail(r, { pending: null });
    const status = r.body.link.status;
    if (status === "approved" || status === "declined") this.set({ error: null, pending: { ...pending, status } });
    else this.set({ error: STILL_WAITING });
  }

  async finishLink(nickname?: string) {
    const pending = this.state.pending;
    if (!pending) return;
    const r = await this.client.call<{ account: AccountView; reconnected: boolean }>(
      "POST",
      `/accounts/links/${pending.id}/finish`,
      nickname?.trim() ? { nickname: nickname.trim().slice(0, 30) } : undefined,
    );
    if (!r.ok) return this.fail(r, r.error === "awaiting_approval" ? {} : { pending: null });
    await this.load({ pending: null, error: null, notice: { kind: r.body.reconnected ? "reconnected" : "added", name: r.body.account.name } });
  }

  cancelLink() {
    this.set({ pending: null, error: null });
  }

  async rename(accountId: string, nickname: string | null) {
    const r = await this.client.call<{ account: AccountView }>("PATCH", `/accounts/${encodeURIComponent(accountId)}`, { nickname: nickname?.trim() ? nickname.trim().slice(0, 30) : null });
    if (!r.ok) return this.fail(r);
    await this.load({ error: null, notice: { kind: "renamed", name: r.body.account.name } });
  }

  async setPurpose(accountId: string, purpose: "personal" | "business") {
    const r = await this.client.call<{ account: AccountView }>("PATCH", `/accounts/${encodeURIComponent(accountId)}`, { purpose });
    if (!r.ok) return this.fail(r);
    await this.load({ error: null, notice: null });
  }

  async makeDefault(accountId: string) {
    const r = await this.client.call<{ account: AccountView }>("PATCH", `/accounts/${encodeURIComponent(accountId)}`, { make_default: true });
    if (!r.ok) return this.fail(r);
    await this.load({ error: null, notice: { kind: "default", name: r.body.account.name } });
  }

  async disconnect(accountId: string) {
    const r = await this.client.call<{ account: AccountView; paused_rule_ids: string[] }>("DELETE", `/accounts/${encodeURIComponent(accountId)}`);
    if (!r.ok) return this.fail(r);
    await this.load({ error: null, notice: { kind: "disconnected", name: r.body.account.name, pausedRules: r.body.paused_rule_ids.length } });
  }

  async balances(): Promise<DemoAccount[]> {
    if (!this.state.loaded) await this.load();
    const r = await this.client.call<BalancesView>("GET", "/balances");
    if (!r.ok) return [];
    return r.body.accounts.map((b): DemoAccount => {
      const item = this.state.accounts.find((a) => a.id === b.account_id);
      const base = { accountId: b.account_id, displayName: b.name, providerName: item?.providerName ?? "", kind: item?.kind ?? "mobile_money" };
      return b.status === "available" && b.available_minor !== undefined
        ? { ...base, status: "available", balance: pesewas(b.available_minor), asOf: b.as_of ?? new Date().toISOString() }
        : { ...base, status: "unavailable", reason: b.reason ?? "provider_unavailable" };
    });
  }

  async answerLinkDemo(answer: "approve" | "decline") {
    const pending = this.state.pending;
    if (!pending) return;
    const r = await this.client.call("POST", `/dev/account-links/${pending.id}/${answer}`);
    if (!r.ok) return this.fail(r);
    await this.checkLink();
  }

  async expireDemo(accountId: string) {
    const r = await this.client.call("POST", `/dev/accounts/${encodeURIComponent(accountId)}/expire`);
    if (!r.ok) return this.fail(r);
    await this.load({ notice: null });
  }
}
