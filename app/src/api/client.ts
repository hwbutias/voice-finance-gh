/**
 * A tiny JSON client for the development API. In the browser the base URL is
 * "/api" and the Vite proxy adds sign-in; tests pass a full URL and headers.
 */

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

export type ApiAnswer<T> =
  | { ok: true; status: number; body: T }
  /** error: the API's code (e.g. "limit_required"); message: its plain-language explanation. */
  | { ok: false; status: number; error: string; message: string; body: Record<string, unknown> };

let restarting = false;

/** Clears the stale sign-in and reloads: the app opens on sign-in. Once per page. */
function signInAgain(): void {
  if (restarting || typeof window === "undefined") return;
  restarting = true;
  try {
    localStorage.removeItem("session");
    localStorage.removeItem("onboarding");
    window.location.reload();
  } catch {
    // No storage or reload (tests): nothing else to do.
  }
}

export class ApiClient {
  constructor(
    readonly baseUrl = "/api",
    private readonly headers: Record<string, string> = {},
    private readonly fetchFn: Fetch = (...args) => fetch(...args),
  ) {}

  async call<T>(method: string, path: string, body?: unknown, extraHeaders: Record<string, string> = {}): Promise<ApiAnswer<T>> {
    const headers: Record<string, string> = { ...this.headers, ...extraHeaders };
    // Signed in on the server: send this device's session (otherwise the dev proxy signs in as the demo user).
    const session = typeof localStorage === "undefined" ? null : localStorage.getItem("session");
    if (session && !Object.keys(headers).some((h) => h.toLowerCase() === "authorization")) headers.Authorization = `Bearer ${session}`;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const res = await this.fetchFn(this.baseUrl + path, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (res.ok) return { ok: true, status: res.status, body: json as T };
    // The server no longer knows this device's sign-in (it was signed out, or the test server lost
    // its data on a restart). Forget it and start sign-in again, rather than look "connecting" forever.
    if (res.status === 401 && json.error === "unauthenticated" && headers.Authorization === `Bearer ${session}` && session) signInAgain();
    return { ok: false, status: res.status, error: String(json.error ?? "failed"), message: String(json.message ?? "Something went wrong."), body: json };
  }

  /** True if the API answers: signed in, or asking for sign-in (401, as on the hosted test site). */
  async reachable(): Promise<boolean> {
    try {
      const answer = await this.call("GET", "/accounts");
      return answer.ok || (answer.status === 401 && answer.error !== "site_locked");
    } catch {
      return false;
    }
  }
}
