/**
 * ADMIN-001: the admin page's API client. It sends only the staff session,
 * never a customer's (the two are separate), and keeps it for this browser tab
 * only (sessionStorage), so closing the tab signs out on this computer.
 */
import type { Fetch } from "../api/client";

export const STAFF_KEY = "staffSession";

export type AdminAnswer<T> = { ok: true; status: number; body: T } | { ok: false; status: number; error: string; message: string };

export class AdminApi {
  constructor(
    private readonly baseUrl = "/api",
    private readonly fetchFn: Fetch = (...args) => fetch(...args),
    private readonly store: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null = typeof sessionStorage === "undefined" ? null : sessionStorage,
  ) {}

  get token(): string | null {
    return this.store?.getItem(STAFF_KEY) ?? null;
  }
  set token(value: string | null) {
    if (value) this.store?.setItem(STAFF_KEY, value);
    else this.store?.removeItem(STAFF_KEY);
  }

  async call<T>(method: string, path: string, body?: unknown): Promise<AdminAnswer<T>> {
    // An explicit (possibly empty) Authorization header: the dev proxy then adds nothing.
    const headers: Record<string, string> = { Authorization: this.token ? `Bearer ${this.token}` : "Bearer -" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    let res: Response;
    try {
      res = await this.fetchFn(this.baseUrl + path, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    } catch {
      return { ok: false, status: 0, error: "unreachable", message: "The development API isn't reachable. Start it with npm run dev:full." };
    }
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (res.ok) return { ok: true, status: res.status, body: json as T };
    if (res.status === 401 && this.token) this.token = null;
    return { ok: false, status: res.status, error: String(json.error ?? "failed"), message: String(json.message ?? "Something went wrong.") };
  }
}
