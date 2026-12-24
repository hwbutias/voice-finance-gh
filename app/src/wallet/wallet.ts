/**
 * The person's MoMo wallet, linked for free from the networks' own transaction messages
 * (src/server/wallet.ts): read on the phone with their consent (Android app), or pasted in the chat.
 */
import { ApiClient } from "../api/client.js";
import { momoSmsHistory, onMomoSms, type MomoMessage } from "../native/bridge";

export type WalletNetwork = { network: "mtn" | "telecel" | "at"; balance_minor: number | null; as_of: string | null; count: number };
export type WalletEntry = { id: string; network: "mtn" | "telecel" | "at" | null; direction: "in" | "out"; kind: string; amount_minor: number; fee_minor: number | null; balance_minor: number | null; counterparty: string | null; txn_id: string | null; reference: string | null; message_at: string };
export type WalletView = { linked: boolean; networks: WalletNetwork[]; recent: WalletEntry[] };
export type WalletAdded = { added: number; duplicate: number; ignored: number; messages: WalletEntry[] };

export interface WalletBackend {
  get(): Promise<WalletView | null>;
  add(messages: Array<{ body: string; sender?: string | null; at?: string | null; source: "phone" | "pasted"; network?: "mtn" | "telecel" | "at" | null }>): Promise<WalletAdded | null>;
  unlink(): Promise<boolean>;
  setAlert?(minMinor: number): Promise<{ linked: boolean } | null>;
  removeAlert?(): Promise<boolean>;
  alert?(): Promise<number | null | undefined>;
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
      for (let i = 0; i < messages.length; i += 200) {
        const r = await this.client.call<WalletAdded>("POST", "/wallet/messages", { messages: messages.slice(i, i + 200) });
        if (!r.ok) return null;
        total = { added: total.added + r.body.added, duplicate: total.duplicate + r.body.duplicate, ignored: total.ignored + r.body.ignored, messages: [...total.messages, ...r.body.messages] };
      }
      return total;
    } catch {
      return null;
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

const fromPhone = (m: MomoMessage) => ({ body: m.body, sender: m.sender, at: new Date(m.at).toISOString(), source: "phone" as const });

/** The last 30 days of MoMo messages on the phone, sent to be read (once, when linking). */
export async function importPhoneHistory(wallet: WalletBackend): Promise<"ok" | "no_permission" | "unavailable" | "unreachable"> {
  const h = await momoSmsHistory();
  if (h.status !== "ok") return h.status;
  if (h.messages.length === 0) return "ok";
  return (await wallet.add(h.messages.map(fromPhone))) ? "ok" : "unreachable";
}

/** New MoMo messages as they arrive (only after the person turned it on); returns a stop function. */
export function followPhoneMessages(wallet: WalletBackend, onAdded: () => void): () => void {
  return onMomoSms((m) => {
    void wallet.add([fromPhone(m)]).then((r) => r && r.added > 0 && onAdded());
  });
}

/** "Tell me when my balance is below 20 cedis", "my balance alert", "remove my balance alert". */
export function balanceAlertIn(words: string): { set: number } | { remove: true } | { show: true } | null {
  const w = words.trim();
  if (/\b(?:remove|delete|stop|cancel|turn\s+off|clear)\b.*\b(?:balance\s+alert|low[-\s]balance)/i.test(w)) return { remove: true };
  if (/^(?:show\s+|what\s+is\s+)?my\s+(?:low[-\s])?balance\s+alert\??$/i.test(w)) return { show: true };
  const set = /\b(?:tell|alert|warn|notify|remind|let)\b.*\bbalance\b.*\b(?:below|under|less\s+than|lower\s+than|drops?\s+(?:below|under)|goes\s+(?:below|under)|falls?\s+(?:below|under))\s*(?:gh₵|ghs|₵)?\s*(\d{1,7}(?:\.\d{1,2})?)|\blow[-\s]balance\s+alert\s+(?:of\s+|at\s+)?(?:gh₵|ghs|₵)?\s*(\d{1,7}(?:\.\d{1,2})?)/i.exec(w);
  const n = set ? Number(set[1] ?? set[2]) : NaN;
  return Number.isFinite(n) && n > 0 ? { set: Math.round(n * 100) } : null;
}
