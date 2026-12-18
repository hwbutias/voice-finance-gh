/**
 * Saved, favourite and recent recipients (PRD REC-001: REC-06, REC-08, REC-09).
 *
 * Kept on this device, like phone contacts: the PRD asks for recipient
 * matching on the device, and the list is never sent to the AI service or the
 * server. Each one was checked with the provider before saving (registered
 * name, never invented), and is checked again on every payment.
 *
 *   "Send GH₵50 to Mummy"                     a nickname
 *   "Send GH₵500 to my landlord"              a nickname ("my" is ignored)
 *   "Send money to the person I paid yesterday"   a recent recipient
 *   "Send 300 cedis to my rent account"       a saved bank account (REC-07), by nickname
 *
 * A bank account is saved only after a successful payment to it, so the holder's name is the
 * one the bank gave. The full number stays on this device; screens show the last 4 digits.
 */

import { maskPhone } from "../../../src/phone.js";

export type SavedRecipient = {
  id: string;
  phoneE164: string;
  national: string;
  /** The provider's registered name when it was saved. */
  registeredName: string;
  network: string;
  nickname: string | null;
  favourite: boolean;
  savedAt: string;
};

export type SavedBankAccount = {
  id: string;
  bankCode: string;
  accountNumber: string;
  /** The account holder's name as the bank gave it when the payment was prepared. */
  registeredName: string;
  nickname: string | null;
  favourite: boolean;
  savedAt: string;
};

export type RecentRecipient = { phoneE164: string; national: string; registeredName: string; network: string; paidAt: string };

export type RecipientsState = { saved: SavedRecipient[]; recent: RecentRecipient[]; banks: SavedBankAccount[] };

export type SaveError = "nickname_taken" | "already_saved" | "nickname_too_long";

const KEY = "recipients";
/** Recent recipients kept (newest first). */
export const MAX_RECENT = 10;
export const MAX_NICKNAME = 30;

type Store = Pick<Storage, "getItem" | "setItem">;

/** "my Landlord " → "landlord": how nicknames are compared. */
export const nicknameKey = (words: string) =>
  words
    .trim()
    .toLowerCase()
    .replace(/^my\s+/, "")
    .replace(/\s+/g, " ");

/** "the person I paid yesterday", "my last recipient": a recent recipient, maybe from yesterday. */
export function recencyOf(words: string): { yesterday: boolean } | null {
  const w = words.toLowerCase();
  const recent =
    /\b(person|people|someone|one|guy|lady|man|woman)\s+(?:that\s+|who\s+)?i\s+(?:paid|sent|send)\b/.test(w) ||
    /\b(last|latest|recent|previous)\s+(?:person|recipient|payee|one)\b/.test(w);
  return recent ? { yesterday: /\byesterday\b/.test(w) } : null;
}

/**
 * Do the name the user expected and the provider's registered name agree?
 * They agree if they share a name ("Ama" and "Ama Mensah"). REC-08: if not,
 * the confirmation card warns before the user confirms.
 */
export function namesAgree(expected: string, registered: string): boolean {
  const parts = (s: string) => new Set(s.toLowerCase().split(/[^a-zɛɔ']+/i).filter((p) => p.length >= 2));
  const theirs = parts(registered);
  return [...parts(expected)].some((p) => theirs.has(p));
}

/** Saved recipients whose registered name matches the spoken name (like phone contacts). */
export function matchSavedByName(spoken: string, saved: readonly SavedRecipient[]): SavedRecipient[] {
  const wanted = spoken.trim().toLowerCase();
  if (wanted === "") return [];
  return saved.filter((r) => {
    const full = r.registeredName.toLowerCase();
    return full === wanted || full.split(/\s+/).some((part) => part.startsWith(wanted));
  });
}

const memory = (): Store => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
};

export class RecipientBook {
  private state: RecipientsState;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly storage: Store = typeof localStorage === "undefined" ? memory() : localStorage,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.state = this.read();
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  getState = () => this.state;

  /** Read again (e.g. after "delete my data" cleared storage). */
  reload() {
    this.state = this.read();
    for (const l of this.listeners) l();
  }

  /** Favourites first, then by name. */
  saved(): SavedRecipient[] {
    return [...this.state.saved].sort((a, b) => Number(b.favourite) - Number(a.favourite) || (a.nickname ?? a.registeredName).localeCompare(b.nickname ?? b.registeredName));
  }

  recent(): RecentRecipient[] {
    return this.state.recent;
  }

  /** Recent recipients paid yesterday (Ghana time is UTC). */
  paidYesterday(): RecentRecipient[] {
    const today = new Date(this.now());
    today.setUTCHours(0, 0, 0, 0);
    const start = today.getTime() - 86_400_000;
    return this.state.recent.filter((r) => {
      const t = Date.parse(r.paidAt);
      return t >= start && t < today.getTime();
    });
  }

  byNickname(words: string): SavedRecipient | null {
    const key = nicknameKey(words);
    return this.state.saved.find((r) => r.nickname !== null && nicknameKey(r.nickname) === key) ?? null;
  }

  /** Saved bank accounts: favourites first, then by name. */
  banks(): SavedBankAccount[] {
    return [...this.state.banks].sort((a, b) => Number(b.favourite) - Number(a.favourite) || (a.nickname ?? a.registeredName).localeCompare(b.nickname ?? b.registeredName));
  }

  /** "my rent", "my rent account", "rent's account" all find the account nicknamed "Rent account". */
  bankByNickname(words: string): SavedBankAccount | null {
    const bare = (w: string) => nicknameKey(w).replace(/(?:'s)?\s+(?:bank\s+)?account$/, "");
    const key = bare(words);
    return this.state.banks.find((b) => b.nickname !== null && bare(b.nickname) === key) ?? null;
  }

  isBankSaved(bankCode: string, accountNumber: string) {
    return this.state.banks.some((b) => b.bankCode === bankCode && b.accountNumber === accountNumber);
  }

  /** Save a bank account the bank has named (after a successful payment to it). */
  saveBank(input: { bankCode: string; accountNumber: string; registeredName: string; nickname?: string | null }): { ok: true; account: SavedBankAccount } | { ok: false; error: SaveError } {
    if (this.isBankSaved(input.bankCode, input.accountNumber)) return { ok: false, error: "already_saved" };
    const nickname = input.nickname?.trim() || null;
    const problem = this.nicknameProblem(nickname, null);
    if (problem) return { ok: false, error: problem };
    const account: SavedBankAccount = {
      id: `b-${this.now().getTime().toString(36)}-${this.state.banks.length}`,
      bankCode: input.bankCode,
      accountNumber: input.accountNumber,
      registeredName: input.registeredName,
      nickname,
      favourite: false,
      savedAt: this.now().toISOString(),
    };
    this.write({ ...this.state, banks: [...this.state.banks, account] });
    return { ok: true, account };
  }

  updateBank(id: string, change: { nickname?: string | null; favourite?: boolean }): { ok: true } | { ok: false; error: SaveError } {
    const current = this.state.banks.find((b) => b.id === id);
    if (!current) return { ok: true };
    const next = { ...current };
    if (change.nickname !== undefined) {
      const nickname = change.nickname?.trim() || null;
      const problem = this.nicknameProblem(nickname, id);
      if (problem) return { ok: false, error: problem };
      next.nickname = nickname;
    }
    if (change.favourite !== undefined) next.favourite = change.favourite;
    this.write({ ...this.state, banks: this.state.banks.map((b) => (b.id === id ? next : b)) });
    return { ok: true };
  }

  removeBank(id: string) {
    this.write({ ...this.state, banks: this.state.banks.filter((b) => b.id !== id) });
  }

  isSaved(phoneE164: string) {
    return this.state.saved.some((r) => r.phoneE164 === phoneE164);
  }

  /** Save a recipient the provider has verified (name and network from the provider). */
  save(input: { phoneE164: string; national: string; registeredName: string; network: string; nickname?: string | null; favourite?: boolean }): { ok: true; recipient: SavedRecipient } | { ok: false; error: SaveError } {
    if (this.isSaved(input.phoneE164)) return { ok: false, error: "already_saved" };
    const nickname = input.nickname?.trim() || null;
    const problem = this.nicknameProblem(nickname, null);
    if (problem) return { ok: false, error: problem };
    const recipient: SavedRecipient = {
      id: `r-${this.now().getTime().toString(36)}-${this.state.saved.length}`,
      phoneE164: input.phoneE164,
      national: input.national,
      registeredName: input.registeredName,
      network: input.network,
      nickname,
      favourite: input.favourite ?? false,
      savedAt: this.now().toISOString(),
    };
    this.write({ ...this.state, saved: [...this.state.saved, recipient] });
    return { ok: true, recipient };
  }

  update(id: string, change: { nickname?: string | null; favourite?: boolean }): { ok: true } | { ok: false; error: SaveError } {
    const current = this.state.saved.find((r) => r.id === id);
    if (!current) return { ok: true };
    const next = { ...current };
    if (change.nickname !== undefined) {
      const nickname = change.nickname?.trim() || null;
      const problem = this.nicknameProblem(nickname, id);
      if (problem) return { ok: false, error: problem };
      next.nickname = nickname;
    }
    if (change.favourite !== undefined) next.favourite = change.favourite;
    this.write({ ...this.state, saved: this.state.saved.map((r) => (r.id === id ? next : r)) });
    return { ok: true };
  }

  remove(id: string) {
    this.write({ ...this.state, saved: this.state.saved.filter((r) => r.id !== id) });
  }

  /** After a successful payment: newest first, one entry per number. */
  recordPayment(r: { phoneE164: string; national: string; registeredName: string; network: string }) {
    const entry: RecentRecipient = { ...r, paidAt: this.now().toISOString() };
    this.write({ ...this.state, recent: [entry, ...this.state.recent.filter((x) => x.phoneE164 !== r.phoneE164)].slice(0, MAX_RECENT) });
  }

  clearRecent() {
    this.write({ ...this.state, recent: [] });
  }

  private nicknameProblem(nickname: string | null, ignoreId: string | null): SaveError | null {
    if (nickname === null) return null;
    if (nickname.length > MAX_NICKNAME) return "nickname_too_long";
    const key = nicknameKey(nickname);
    // Nicknames are unique across people and bank accounts: "my landlord" must mean one payee.
    const taken = [...this.state.saved, ...this.state.banks].some((r) => r.id !== ignoreId && r.nickname !== null && nicknameKey(r.nickname) === key);
    return taken ? "nickname_taken" : null;
  }

  private read(): RecipientsState {
    try {
      const parsed = JSON.parse(this.storage.getItem(KEY) ?? "null") as Partial<RecipientsState> | null;
      return {
        saved: Array.isArray(parsed?.saved) ? parsed.saved : [],
        recent: Array.isArray(parsed?.recent) ? parsed.recent : [],
        banks: Array.isArray(parsed?.banks) ? parsed.banks : [],
      };
    } catch {
      return { saved: [], recent: [], banks: [] };
    }
  }

  private write(state: RecipientsState) {
    this.state = state;
    this.storage.setItem(KEY, JSON.stringify(state));
    for (const l of this.listeners) l();
  }
}

/** "024 ••• 1250" for a stored recipient. */
export const maskedOf = (r: { phoneE164: string; national: string }) => maskPhone({ e164: r.phoneE164, national: r.national });
