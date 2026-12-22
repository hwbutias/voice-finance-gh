/**
 * Activity for payments made in the person's own network or bank menu (src/server/menu-activity.ts).
 * Recorded when the person starts one in the chat; ended by the network's own message (Android
 * app) or by the person ("It went through" / "It didn't").
 */
import { ApiClient } from "../api/client";
import type { UssdHandoff } from "../voice/ussd";
import { networkName } from "../voice/ussd";

export type MenuKind = "send" | "bill" | "bank_send" | "loan" | "data" | "cash_out" | "cash_in";
export type MenuStatus = "started" | "successful" | "failed" | "unknown";

export type MenuRecord = {
  id: string;
  kind: MenuKind;
  provider: string;
  code: string;
  amount_minor: number | null;
  counterparty: string | null;
  reference: string | null;
  status: MenuStatus;
  status_by: "network" | "person" | null;
  network_text: string | null;
  created_at: string;
};

export interface MenuActivityBackend {
  start(handoff: UssdHandoff): Promise<string | null>;
  finish(id: string, status: Exclude<MenuStatus, "started">, by: "network" | "person", text?: string | null): Promise<boolean>;
  list(): Promise<MenuRecord[] | null>;
}

const KINDS = new Set<UssdHandoff["purpose"]>(["send", "bill", "bank_send", "loan", "data", "cash_out", "cash_in", "airtime"]);

/** What a hand-off records, or null for menus that move no money (balances, Mashup…). */
export function recordFor(h: UssdHandoff): { kind: MenuKind; provider: string; code: string; amount_minor: number | null; counterparty: string | null; reference: string | null } | null {
  if (!KINDS.has(h.purpose)) return null;
  const provider = h.bank ? h.bank.name : networkName(h.network, true);
  const amount = h.send?.amount ?? h.bank?.transfer?.amount ?? h.bill?.amount ?? h.cash?.amount ?? h.airtime?.amount ?? null;
  const counterparty = h.send
    ? h.send.national
    : h.bank?.transfer
      ? `${h.bank.transfer.toBank} ${h.bank.transfer.account}`.slice(0, 60)
      : h.bill
        ? [h.bill.biller, h.bill.account].filter(Boolean).join(" ").slice(0, 60) || null
        : (h.airtime?.national ?? null);
  return { kind: h.purpose as MenuKind, provider, code: h.code, amount_minor: amount, counterparty, reference: h.send?.reference ?? null };
}

export class ApiMenuActivity implements MenuActivityBackend {
  constructor(private readonly client: ApiClient = new ApiClient()) {}

  async start(handoff: UssdHandoff) {
    const record = recordFor(handoff);
    if (!record) return null;
    try {
      const r = await this.client.call<{ id: string }>("POST", "/menu-activity", record);
      return r.ok ? r.body.id : null;
    } catch {
      return null;
    }
  }

  async finish(id: string, status: Exclude<MenuStatus, "started">, by: "network" | "person", text?: string | null) {
    try {
      return (await this.client.call("PATCH", `/menu-activity/${encodeURIComponent(id)}`, { status, by, ...(text ? { text: text.slice(0, 300) } : {}) })).ok;
    } catch {
      return false;
    }
  }

  async list() {
    try {
      const r = await this.client.call<{ activity: MenuRecord[] }>("GET", "/menu-activity");
      return r.ok ? r.body.activity : null;
    } catch {
      return null;
    }
  }
}

/** The Android app's final word on a menu, as an activity status. Null: not final, or nothing to say. */
export function outcomeOf(status: string): Exclude<MenuStatus, "started"> | null {
  if (status === "result") return "successful";
  if (status === "carrier_error" || status === "failed") return "failed";
  if (status === "pending_check_approvals") return "unknown";
  return null;
}
