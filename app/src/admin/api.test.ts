/** ADMIN-001: the admin page's client sends only the staff session, and signs in against the real dev API. */
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { openDatabase } from "../../../src/db/index.js";
import { createDevServer, DEMO_USER, seedDemoData } from "../../../src/server/dev.js";
import { serve } from "../../../src/server/http.js";
import { AdminApi } from "./api";

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};
let server: Server | null = null;
afterEach(() => new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve())));

describe("AdminApi", () => {
  it("signs in as staff, keeps the token for the tab only, and forgets it when it stops working", async () => {
    const db = openDatabase();
    seedDemoData(db, new Date());
    const seen: string[] = [];
    // The customer API would accept this demo token; the admin API must not.
    const { handler } = createDevServer(db, (r) => (r.headers.authorization === "Bearer customer-token-0123456789abcdef0123" ? DEMO_USER : null));
    server = await serve(handler, 0);
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const store = memory();
    const api = new AdminApi(base, (url, init) => (seen.push(String((init?.headers as Record<string, string>).Authorization)), fetch(url, init)), store);

    const start = await api.call<{ demo_code: string }>("POST", "/admin/auth/start", { email: "auditor@staff.demo" });
    expect(start.ok).toBe(true);
    const code = start.ok ? start.body.demo_code : "";
    const verify = await api.call<{ token: string }>("POST", "/admin/auth/verify", { email: "auditor@staff.demo", code });
    expect(verify.ok).toBe(true);
    if (verify.ok) api.token = verify.body.token;
    expect(store.getItem("staffSession")).toBe(api.token);
    expect((await api.call("GET", "/admin/audit")).ok).toBe(true);
    expect(seen.every((h) => h === "Bearer -" || h === `Bearer ${api.token}`)).toBe(true);

    db.prepare("UPDATE staff_sessions SET revoked_at = ?").run(new Date().toISOString());
    expect((await api.call("GET", "/admin/me")).status).toBe(401);
    expect(api.token).toBeNull();
  });
});
