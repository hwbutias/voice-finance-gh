/**
 * The person's MoMo wallet, linked for free from the networks' own transaction messages
 * (src/server/wallet.ts): read on the phone with their consent (Android app), or pasted in the chat.
 */
import { ApiClient } from "../api/client.js";
import { momoSmsHistory, onMomoSms, type MomoMessage } from "../native/bridge";

export type WalletNetwork = { network: "mtn" | "telecel" | "at"; balance_minor: number | null; as_of: string | null; count: number };
export type WalletEntry = { id: string; network: "mtn" | "telecel" | "at" | null; direction: "in" | "out"; kind: string; amount_minor: number; fee_minor: number | null; balance_minor: number | null; counterparty: string | null; txn_id: string | null; reference: string | null; message_at: string };
export type WalletLink = { national: string; network: "mtn" | "telecel" | "at" | null; verified: boolean };
export type WalletView = { linked: boolean; link?: WalletLink | null; networks: WalletNetwork[]; recent: WalletEntry[] };
export type LinkStart = { verified: true; link: WalletLink } | { verified: false; sent: true; code?: string } | { error: string };
export type WalletAdded = { added: number; duplicate: number; ignored: number; messages: WalletEntry[] };

export interface WalletBackend {
  get(): Promise<WalletView | null>;
  add(messages: Array<{ body: string; sender?: string | null; at?: string | null; source: "phone" | "pasted"; network?: "mtn" | "telecel" | "at" | null }>): Promise<WalletAdded | null>;
  unlink(): Promise<boolean>;
  setAlert?(minMinor: number): Promise<{ linked: boolean } | null>;
  link?(phone: string, network: "mtn" | "telecel" | "at" | null): Promise<LinkStart>;
  verify?(code: string): Promise<{ verified: true; link: WalletLink } | { error: string }>;
  removeAlert?(): Promise<boolean>;
  alert?(): Promise<number | null | undefined>;
}

/** Messages split so each request stays well under the server's 16 KB limit (and at most 200). */
export function batches<T>(messages: readonly T[], maxBytes = 12_000): T[][] {
  const out: T[][] = [];
  let current: T[] = [];
  let size = 0;
  for (const m of messages) {
    const bytes = new TextEncoder().encode(JSON.stringify(m)).length + 1;
    if (current.length > 0 && (size + bytes > maxBytes || current.length >= 200)) {
      out.push(current);
      current = [];
      size = 0;
    }
    current.push(m);
    size += bytes;
  }
  if (current.length > 0) out.push(current);
  return out;
}

export class ApiWallet implements WalletBackend {
  constructor(private readonly client: ApiClient = new ApiClient()) {}
  async get() {
    try {
      const r = await this.client.call<WalletView>("GET", "/wallet");
      return r.ok ? r.body : null;
    } catch {
      return null;
    }
  }
  async add(messages: Array<{ body: string; sender?: string | null; at?: string | null; source: "phone" | "pasted"; network?: "mtn" | "telecel" | "at" | null }>) {
    try {
      let total: WalletAdded = { added: 0, duplicate: 0, ignored: 0, messages: [] };
      // Requests to the server are limited in size (16 KB): a month of messages goes in small batches.
      for (const batch of batches(messages)) {
        const r = await this.client.call<WalletAdded>("POST", "/wallet/messages", { messages: batch });
        if (!r.ok) return null;
        total = { added: total.added + r.body.added, duplicate: total.duplicate + r.body.duplicate, ignored: total.ignored + r.body.ignored, messages: [...total.messages, ...r.body.messages] };
      }
      return total;
    } catch {
      return null;
    }
  }
  async link(phone: string, network: "mtn" | "telecel" | "at" | null): Promise<LinkStart> {
    try {
      const r = await this.client.call<LinkStart & { error?: string }>("POST", "/wallet/link", { phone, network });
      return r.ok ? r.body : { error: (r.body as { error?: string } | undefined)?.error ?? "unreachable" };
    } catch {
      return { error: "unreachable" };
    }
  }
  async verify(code: string): Promise<{ verified: true; link: WalletLink } | { error: string }> {
    try {
      const r = await this.client.call<{ verified: true; link: WalletLink }>("POST", "/wallet/link/verify", { code });
      return r.ok ? r.body : { error: (r.body as { error?: string } | undefined)?.error ?? "unreachable" };
    } catch {
      return { error: "unreachable" };
    }
  }
  async setAlert(minMinor: number) {
    try {
      const r = await this.client.call<{ linked: boolean }>("PUT", "/wallet/alert", { min_minor: minMinor });
      return r.ok ? { linked: r.body.linked } : null;
    } catch {
      return null;
    }
  }
  async removeAlert() {
    try {
      return (await this.client.call("DELETE", "/wallet/alert")).ok;
    } catch {
      return false;
    }
  }
  /** The alert level, null for none, undefined when the server can't be reached. */
  async alert() {
    try {
      const r = await this.client.call<{ alert: { min_minor: number } | null }>("GET", "/wallet/alert");
      return r.ok ? (r.body.alert?.min_minor ?? null) : undefined;
    } catch {
      return undefined;
    }
  }
  async unlink() {
    try {
      return (await this.client.call("DELETE", "/wallet")).ok;
    } catch {
      return false;
    }
  }
}

const fromPhone = (m: MomoMessage) => ({ body: m.body.slice(0, 2000), sender: m.sender.slice(0, 40), at: Number.isFinite(m.at) && m.at > 0 ? new Date(m.at).toISOString() : null, source: "phone" as const });

/** What linking found, to say plainly (counts only; unlisted sender names never leave the app). */
export type HistoryResult =
  | { status: "ok"; found: number; added: number; ignored: number; withSecret: number; fromMomo: number | null; unlisted: string[] }
  | { status: "no_permission" | "unavailable" | "unreachable" };

/** The last 30 days of MoMo messages on the phone, sent to be read (when linking, or "read again"). */
export async function importPhoneHistory(wallet: WalletBackend): Promise<HistoryResult> {
  const h = await momoSmsHistory();
  if (h.status !== "ok") return { status: h.status };
  const base = { found: h.messages.length, withSecret: h.withSecret ?? 0, fromMomo: h.fromMomo ?? null, unlisted: h.unlisted ?? [] };
  if (h.messages.length === 0) return { status: "ok", added: 0, ignored: 0, ...base };
  const r = await wallet.add(h.messages.map(fromPhone));
  return r ? { status: "ok", added: r.added + r.duplicate, ignored: r.ignored, ...base } : { status: "unreachable" };
}

/** New MoMo messages as they arrive (only after the person turned it on); returns a stop function. */
export function followPhoneMessages(wallet: WalletBackend, onAdded: () => void): () => void {
  return onMomoSms((m) => {
    void wallet.add([fromPhone(m)]).then((r) => r && r.added > 0 && onAdded());
  });
}


export { balanceAlertIn } from "./alert.js";
