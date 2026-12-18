/**
 * How onboarding signs you in. Same screens, two backends:
 *  - LocalSignIn: the in-browser demo (code made and checked on this device).
 *  - ServerSignIn: the dev API server (POST /auth/register, /auth/verify), which
 *    returns a session for this device. The test servers return the code to show on
 *    screen; the real-mode server sends it by SMS only (demoCode is then null).
 *
 * The session token is kept in this browser's storage. Fine for a prototype; a
 * real app keeps it in the phone's secure storage.
 */

import type { GhanaPhone } from "../../../src/phone.js";
import { ApiClient } from "../api/client";
import { checkCode, issueCode, type CodeCheck, type PendingCode } from "./flow";

export type CodeSent = { ok: true; demoCode: string | null } | { ok: false; message: string; error?: string };
export type Verified = { ok: true } | { ok: false; result: Exclude<CodeCheck, "ok"> | "failed"; message?: string };

export interface SignInBackend {
  readonly kind: "local" | "server";
  sendCode(phone: GhanaPhone): Promise<CodeSent>;
  verify(phone: GhanaPhone, code: string, language: "en" | "tw"): Promise<Verified>;
}

export const SESSION_KEY = "session";

export function sessionToken(storage: Pick<Storage, "getItem"> | null = typeof localStorage === "undefined" ? null : localStorage): string | null {
  return storage?.getItem(SESSION_KEY) ?? null;
}

export function clearSession(storage: Pick<Storage, "removeItem"> = localStorage): void {
  storage.removeItem(SESSION_KEY);
}

export class LocalSignIn implements SignInBackend {
  readonly kind = "local" as const;
  private pending: PendingCode | null = null;
  async sendCode(phone: GhanaPhone): Promise<CodeSent> {
    this.pending = issueCode(phone, Date.now());
    return { ok: true, demoCode: this.pending.code };
  }
  async verify(_phone: GhanaPhone, code: string, _language?: "en" | "tw"): Promise<Verified> {
    if (!this.pending) return { ok: false, result: "expired" };
    const { result, pending } = checkCode(this.pending, code, Date.now());
    this.pending = pending;
    return result === "ok" ? { ok: true } : { ok: false, result };
  }
}

export class ServerSignIn implements SignInBackend {
  readonly kind = "server" as const;
  constructor(
    private readonly client = new ApiClient(),
    private readonly storage: Pick<Storage, "setItem"> = localStorage,
    private readonly device = "This browser",
  ) {}

  async sendCode(phone: GhanaPhone): Promise<CodeSent> {
    const r = await this.client.call<{ demo_code?: string }>("POST", "/auth/register", { phone: phone.e164 });
    if (!r.ok) return { ok: false, message: r.message, error: r.error };
    return { ok: true, demoCode: r.body.demo_code ?? null };
  }

  async verify(phone: GhanaPhone, code: string, language: "en" | "tw"): Promise<Verified> {
    const r = await this.client.call<{ token: string }>("POST", "/auth/verify", { phone: phone.e164, code, device: this.device, language });
    if (r.ok) {
      this.storage.setItem(SESSION_KEY, r.body.token);
      return { ok: true };
    }
    const result = r.error === "code_wrong" ? "wrong" : r.error === "code_expired" || r.error === "no_code" ? "expired" : r.error === "too_many_attempts" ? "too_many_attempts" : "failed";
    return { ok: false, result, message: r.message };
  }
}
