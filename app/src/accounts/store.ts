/**
 * Connected accounts (PRD ACC-001): add, name, choose a default, reconnect,
 * disconnect. The screen talks to an AccountsBackend: this in-browser demo,
 * or ApiAccountsStore (api-store.ts), which keeps everything on the dev server.
 *
 * Adding or reconnecting always waits for the user to approve on the
 * provider's own prompt (simulated here by "Approve on provider prompt").
 * The app never asks for a PIN, password or OTP.
 */

import { maskPhone, normalizeGhanaPhone } from "../../../src/phone.js";
import { ALL_DEMO_PROVIDERS, DEMO_PROVIDERS } from "../../../src/provider/demo-data.js";
import { MockProvider } from "../../../src/provider/mock.js";
import type { ProviderKind } from "../../../src/provider/types.js";
import type { DemoAccount } from "../demo";

export type ConnectionStatus = "connected" | "expired" | "revoked";

export type AccountItem = {
  id: string;
  /** What the app shows: the user's own name if they gave one. */
  name: string;
  nickname: string | null;
  providerId: string;
  providerName: string;
  kind: ProviderKind;
  masked: string;
  status: ConnectionStatus;
  isDefault: boolean;
  /** ACC-10: shown in Business mode when "business". */
  purpose: "personal" | "business";
};

export type ProviderOption = { id: string; name: string; kind: ProviderKind };

/** An add or reconnect waiting for the provider's answer. */
export type PendingLink = {
  id: string;
  providerName: string;
  masked: string;
  /** Set when reconnecting an account the user has. */
  reconnects: string | null;
  status: "waiting" | "approved" | "declined";
  instructions: string;
  /** Linking only checked the number; ownership is proven on each payment (MTN). */
  ownershipOnEachPayment?: boolean;
};

export type AccountsState = {
  loaded: boolean;
  accounts: AccountItem[];
  providers: ProviderOption[];
  pending: PendingLink | null;
  /** The last problem, in plain words (cleared by the next action). */
  error: string | null;
  /** Shown after an action: e.g. "1 rule paused". */
  notice: AccountsNotice | null;
};

export type AccountsNotice =
  | { kind: "added"; name: string }
  | { kind: "reconnected"; name: string }
  | { kind: "disconnected"; name: string; pausedRules: number }
  | { kind: "renamed"; name: string }
  | { kind: "default"; name: string };

export interface AccountsBackend {
  subscribe: (listener: () => void) => () => void;
  getState: () => AccountsState;
  load(): Promise<void>;
  startLink(providerId: string, accountNumber: string): Promise<void>;
  reconnect(accountId: string): Promise<void>;
  /** Ask the provider whether the user approved yet. */
  checkLink(): Promise<void>;
  finishLink(nickname?: string): Promise<void>;
  cancelLink(): void;
  rename(accountId: string, nickname: string | null): Promise<void>;
  makeDefault(accountId: string): Promise<void>;
  /** ACC-10: keep business money apart from personal money. */
  setPurpose(accountId: string, purpose: "personal" | "business"): Promise<void>;
  disconnect(accountId: string): Promise<void>;
  /** Balances for Home: connected accounts only, under their own names. */
  balances(): Promise<DemoAccount[]>;
  // Prototype controls (stand-ins for the provider): not part of the product.
  answerLinkDemo(answer: "approve" | "decline"): Promise<void>;
  expireDemo(accountId: string): Promise<void>;
}

/** "024 ••• 1250" for a phone number, "••• 2345" for a bank account. Same rule as the server. */
export function maskNumber(number: string): string {
  const phone = normalizeGhanaPhone(number);
  return phone.ok ? maskPhone(phone.phone) : `••• ${number.replace(/\D/g, "").slice(-4)}`;
}

export const STILL_WAITING = "Still waiting for your approval on the provider's prompt.";

export const EMPTY_ACCOUNTS: AccountsState = { loaded: false, accounts: [], providers: [], pending: null, error: null, notice: null };

/** Shared listener plumbing for both stores. */
export abstract class Observable {
  protected state: AccountsState = EMPTY_ACCOUNTS;
  private readonly listeners = new Set<() => void>();
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  getState = () => this.state;
  protected set(change: Partial<AccountsState>) {
    this.state = { ...this.state, ...change };
    for (const l of this.listeners) l();
  }
}

type Saved = {
  nicknames: Record<string, string>;
  /** Demo accounts linked so far (all of DEMO_PROVIDERS to start with). */
  linked: string[];
  revoked: string[];
  expired: string[];
  defaultId: string | null;
  /** Accounts marked for business use (older saved data has none). */
  business?: string[];
};

const KEY = "accountsLocal";
const DEFAULT_SAVED = (): Saved => ({
  nicknames: {},
  linked: DEMO_PROVIDERS.flatMap((p) => p.accounts.map((a) => a.id)),
  revoked: [],
  expired: [],
  defaultId: null,
});

/**
 * In-browser demo. Linking uses the same simulated providers as the server
 * (they look the number up and wait for approval); the choices are kept in
 * this browser's storage.
 */
export class LocalAccountsStore extends Observable implements AccountsBackend {
  private readonly providers = Object.fromEntries(ALL_DEMO_PROVIDERS.map((c) => [c.providerId, new MockProvider(c)]));
  private link: { id: string; providerId: string; providerLinkId: string; masked: string; reconnects: string | null } | null = null;
  private counter = 0;

  constructor(private readonly storage: Pick<Storage, "getItem" | "setItem"> | null = typeof localStorage === "undefined" ? null : localStorage) {
    super();
  }

  private saved(): Saved {
    try {
      const raw = this.storage?.getItem(KEY);
      return raw ? { ...DEFAULT_SAVED(), ...(JSON.parse(raw) as Partial<Saved>) } : DEFAULT_SAVED();
    } catch {
      return DEFAULT_SAVED();
    }
  }

  private save(change: (s: Saved) => Saved) {
    this.storage?.setItem(KEY, JSON.stringify(change(this.saved())));
  }

  private items(): AccountItem[] {
    const s = this.saved();
    return ALL_DEMO_PROVIDERS.flatMap((p) =>
      p.accounts
        .filter((a) => s.linked.includes(a.id))
        .map((a) => ({
          id: a.id,
          name: s.nicknames[a.id] ?? a.displayName,
          nickname: s.nicknames[a.id] ?? null,
          providerId: p.providerId,
          providerName: p.providerName,
          kind: p.kind,
          masked: a.number ? maskNumber(a.number) : "•••",
          status: s.revoked.includes(a.id) ? ("revoked" as const) : s.expired.includes(a.id) ? ("expired" as const) : ("connected" as const),
          isDefault: s.defaultId === a.id,
          purpose: (s.business ?? []).includes(a.id) ? "business" : "personal",
        })),
    );
  }

  private refresh(change: Partial<AccountsState> = {}) {
    this.set({
      loaded: true,
      accounts: this.items(),
      providers: ALL_DEMO_PROVIDERS.map((p) => ({ id: p.providerId, name: p.providerName, kind: p.kind })),
      ...change,
    });
  }

  private find(accountId: string) {
    return this.items().find((a) => a.id === accountId);
  }

  async load() {
    this.refresh();
  }

  private async begin(providerId: string, ask: { accountNumber: string } | { accountId: string }, masked: string, reconnects: string | null) {
    const provider = this.providers[providerId];
    if (!provider) return this.refresh({ error: "That provider can't be connected here.", notice: null });
    const started = await provider.linkAccount(ask);
    if (!started.ok) return this.refresh({ error: started.message, notice: null });
    const name = ALL_DEMO_PROVIDERS.find((p) => p.providerId === providerId)!.providerName;
    this.link = { id: `link-${++this.counter}`, providerId, providerLinkId: started.value.linkId, masked, reconnects };
    this.refresh({ error: null, notice: null, pending: { id: this.link.id, providerName: name, masked, reconnects, status: "waiting", instructions: started.value.instructions } });
  }

  startLink(providerId: string, accountNumber: string) {
    return this.begin(providerId, { accountNumber }, maskNumber(accountNumber), null);
  }

  async reconnect(accountId: string) {
    const account = this.find(accountId);
    if (!account) return;
    await this.begin(account.providerId, { accountId }, account.masked, accountId);
  }

  async checkLink() {
    if (!this.link || !this.state.pending) return;
    const answer = await this.providers[this.link.providerId]!.linkStatus(this.link.providerLinkId);
    if (!answer.ok) return this.set({ error: answer.message });
    if (answer.value.status === "awaiting_approval") return this.set({ error: STILL_WAITING });
    this.set({ error: null, pending: { ...this.state.pending, status: answer.value.status } });
  }

  async finishLink(nickname?: string) {
    await this.checkLink();
    const link = this.link;
    const pending = this.state.pending;
    if (!link || !pending) return;
    if (pending.status === "waiting") return this.refresh({ error: "Approve on your provider's prompt first." });
    if (pending.status === "declined") {
      this.link = null;
      return this.refresh({ pending: null, error: "The provider says it wasn't approved. Nothing was connected." });
    }
    const answer = await this.providers[link.providerId]!.linkStatus(link.providerLinkId);
    if (!answer.ok || answer.value.status !== "approved") return;
    const accountId = answer.value.accountId;
    if (link.reconnects && link.reconnects !== accountId) return this.refresh({ error: "The provider approved a different account." });
    const existed = this.saved().linked.includes(accountId);
    this.save((s) => ({
      ...s,
      linked: existed ? s.linked : [...s.linked, accountId],
      revoked: s.revoked.filter((id) => id !== accountId),
      expired: s.expired.filter((id) => id !== accountId),
      nicknames: nickname?.trim() ? { ...s.nicknames, [accountId]: nickname.trim().slice(0, 30) } : s.nicknames,
    }));
    this.link = null;
    const name = this.find(accountId)!.name;
    this.refresh({ pending: null, error: null, notice: { kind: existed ? "reconnected" : "added", name } });
  }

  cancelLink() {
    this.link = null;
    this.refresh({ pending: null, error: null });
  }

  async rename(accountId: string, nickname: string | null) {
    const clean = nickname?.trim() ? nickname.trim().slice(0, 30) : null;
    this.save((s) => {
      const nicknames = { ...s.nicknames };
      if (clean) nicknames[accountId] = clean;
      else delete nicknames[accountId];
      return { ...s, nicknames };
    });
    this.refresh({ error: null, notice: { kind: "renamed", name: this.find(accountId)?.name ?? "" } });
  }

  async setPurpose(accountId: string, purpose: "personal" | "business") {
    this.save((s) => {
      const others = (s.business ?? []).filter((id) => id !== accountId);
      return { ...s, business: purpose === "business" ? [...others, accountId] : others };
    });
    this.refresh({ error: null, notice: null });
  }

  async makeDefault(accountId: string) {
    if (this.find(accountId)?.status !== "connected") return this.refresh({ error: "Reconnect this account before making it your default.", notice: null });
    this.save((s) => ({ ...s, defaultId: accountId }));
    this.refresh({ error: null, notice: { kind: "default", name: this.find(accountId)!.name } });
  }

  async disconnect(accountId: string) {
    const name = this.find(accountId)?.name ?? "";
    this.save((s) => ({ ...s, revoked: [...new Set([...s.revoked, accountId])], defaultId: s.defaultId === accountId ? null : s.defaultId }));
    // The in-browser demo's rules are separate (automation store); the server pauses them for real.
    this.refresh({ error: null, notice: { kind: "disconnected", name, pausedRules: 0 } });
  }

  async balances(): Promise<DemoAccount[]> {
    const connected = this.items().filter((a) => a.status === "connected");
    return Promise.all(
      connected.map(async (a): Promise<DemoAccount> => {
        const base = { accountId: a.id, displayName: a.name, providerName: a.providerName, kind: a.kind };
        const result = await this.providers[a.providerId]!.getBalance(a.id);
        return result.ok ? { ...base, status: "available", balance: result.value.available, asOf: result.value.asOf } : { ...base, status: "unavailable", reason: result.error };
      }),
    );
  }

  async answerLinkDemo(answer: "approve" | "decline") {
    if (!this.link) return;
    const provider = this.providers[this.link.providerId]!;
    if (answer === "approve") provider.approveLink(this.link.providerLinkId);
    else provider.declineLink(this.link.providerLinkId);
    await this.checkLink();
  }

  async expireDemo(accountId: string) {
    this.save((s) => ({ ...s, expired: [...new Set([...s.expired, accountId])] }));
    this.refresh({ notice: null });
  }
}
