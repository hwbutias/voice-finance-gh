/**
 * Phase 5: payments prepared offline (PRD §21: "Offline preparation must not be
 * represented as offline payment execution").
 *
 * A draft is only the user's own note of what to send: who (a phone number,
 * often a saved recipient), how much, and optionally from which account. It is
 * kept on this device. Nothing about it reaches a provider until the user is
 * online and sends it through the usual steps: the provider's registered name,
 * the fee, the scam check, the user's confirmation and the provider's own
 * approval prompt.
 */

import { validateIntent, type ValidatedIntent } from "../../../src/intent.js";
import { parseCedis, type Pesewas } from "../../../src/money.js";
import { normalizeGhanaPhone } from "../../../src/phone.js";

export type PaymentDraft = {
  id: string;
  phoneE164: string;
  national: string;
  /** The saved recipient's nickname or registered name, when chosen from saved recipients. Checked again when sent. */
  label: string | null;
  amountMinor: Pesewas;
  /** Null: choose when sending (the default account, or compare fees then). */
  sourceAccountId: string | null;
  note: string | null;
  createdAt: string;
};

export type DraftInput = { phone: string; label?: string | null; amount: string; sourceAccountId?: string | null; note?: string };
export type DraftError = "phone_invalid" | "amount_invalid" | "note_too_long" | "too_many";

/** Enough for real use; a long list of unsent payments is itself a warning sign. */
export const MAX_DRAFTS = 20;
/** Same cap as a single payment the assistant prepares. */
const MAX_AMOUNT = 10_000_000 as Pesewas;

type Store = Pick<Storage, "getItem" | "setItem">;
const KEY = "paymentDrafts";

export class DraftStore {
  private drafts: PaymentDraft[];
  private readonly listeners = new Set<() => void>();
  private counter = 0;

  constructor(
    private readonly storage: Store | null = typeof localStorage === "undefined" ? null : localStorage,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.drafts = this.read();
  }

  private read(): PaymentDraft[] {
    try {
      const parsed = JSON.parse(this.storage?.getItem(KEY) ?? "[]") as unknown;
      return Array.isArray(parsed) ? (parsed as PaymentDraft[]).filter((d) => typeof d?.id === "string" && Number.isInteger(d.amountMinor)) : [];
    } catch {
      return [];
    }
  }

  private write(drafts: PaymentDraft[]) {
    this.drafts = drafts;
    this.storage?.setItem(KEY, JSON.stringify(drafts));
    for (const l of this.listeners) l();
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  /** Newest first. */
  getState = (): readonly PaymentDraft[] => this.drafts;

  /** Checked on the device only: a valid Ghana number and a sensible amount. */
  add(input: DraftInput): { ok: true; draft: PaymentDraft } | { ok: false; error: DraftError } {
    const phone = normalizeGhanaPhone(input.phone);
    if (!phone.ok) return { ok: false, error: "phone_invalid" };
    const amount = parseCedis(input.amount);
    if (!amount.ok || amount.pesewas <= 0 || amount.pesewas > MAX_AMOUNT) return { ok: false, error: "amount_invalid" };
    const note = input.note?.trim() ?? "";
    if (note.length > 140) return { ok: false, error: "note_too_long" };
    if (this.drafts.length >= MAX_DRAFTS) return { ok: false, error: "too_many" };
    const at = this.now();
    const draft: PaymentDraft = {
      id: `draft-${at.getTime().toString(36)}-${++this.counter}`,
      phoneE164: phone.phone.e164,
      national: phone.phone.national,
      label: input.label ?? null,
      amountMinor: amount.pesewas,
      sourceAccountId: input.sourceAccountId ?? null,
      note: note || null,
      createdAt: at.toISOString(),
    };
    this.write([draft, ...this.drafts]);
    return { ok: true, draft };
  }

  remove(id: string): void {
    this.write(this.drafts.filter((d) => d.id !== id));
  }

  /** Drafts are this device's only: deleting local data clears them. */
  clear(): void {
    this.write([]);
  }
}

/**
 * The draft as a request to the assistant's usual checks, exactly as if the
 * user had said it. accountIds: the accounts the user has now (a draft's
 * account may have been disconnected since; then it asks).
 */
export function draftIntent(draft: PaymentDraft, accountIds: readonly string[]): ValidatedIntent | null {
  const source = draft.sourceAccountId && accountIds.includes(draft.sourceAccountId) ? draft.sourceAccountId : null;
  const result = validateIntent(
    {
      intent: "money_transfer",
      language: "en",
      currency: "GHS",
      amount_minor: draft.amountMinor,
      source_account_id: source,
      recipient: { type: "phone_number", phone_number: draft.national },
      reference: draft.note,
      status: "draft",
    },
    { accountIds: [...accountIds] },
  );
  return result.ok ? result.intent : null;
}
