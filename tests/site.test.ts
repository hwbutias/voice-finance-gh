import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { accessToken, createSite, fileFor } from "../src/server/site.js";
import type { Handler } from "../src/server/http.js";

const PASSWORD = "correct-horse-battery";
const dist = mkdtempSync(join(tmpdir(), "site-"));
mkdirSync(join(dist, "assets"));
writeFileSync(join(dist, "index.html"), "<!doctype html><p>app</p>");
writeFileSync(join(dist, "admin.html"), "<!doctype html><p>admin</p>");
writeFileSync(join(dist, "sw.js"), "self.x=1");
writeFileSync(join(dist, "assets", "main-abc.js"), "console.log(1)");
writeFileSync(join(tmpdir(), "secret-outside.txt"), "nope");

const seen: string[] = [];
const handler: Handler = async (request) => {
  seen.push(`${request.method} ${request.path}`);
  return { status: 200, body: { path: request.path } };
};

let server: Server;
let base = "";
let clock = 0;
beforeAll(async () => {
  const site = createSite({ password: PASSWORD, distDir: dist, handler, now: () => clock });
  server = createServer((req, res) => void site(req, res));
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((done) => server.close(() => done())));

const withCookie = { cookie: `site_access=${accessToken(PASSWORD)}` };
const login = (password: string, ip = "1.1.1.1") =>
  fetch(`${base}/__access`, {
    method: "POST",
    redirect: "manual",
    headers: { "content-type": "application/x-www-form-urlencoded", "x-forwarded-for": ip, "x-forwarded-proto": "https" },
    body: new URLSearchParams({ password }),
  });

describe("hosted test site", () => {
  it("shows only the password page until the password is given", async () => {
    const page = await fetch(`${base}/`);
    expect(page.status).toBe(401);
    const text = await page.text();
    expect(text).toContain("Enter the password");
    expect(text).toContain("<title>Voice Finance demo</title>");
    expect(text).toContain("test money only, never real money");
    expect(page.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    const api = await fetch(`${base}/api/accounts`);
    expect(api.status).toBe(401);
    expect(await api.json()).toMatchObject({ error: "site_locked" });
    expect(seen).toEqual([]);
    expect((await fetch(`${base}/healthz`)).status).toBe(200);
  });

  it("the right password sets a secure, HttpOnly cookie; a wrong one doesn't", async () => {
    const wrong = await login("guess-guess-guess");
    expect(wrong.status).toBe(401);
    expect(wrong.headers.get("set-cookie")).toBeNull();
    const right = await login(PASSWORD);
    expect(right.status).toBe(303);
    const cookie = right.headers.get("set-cookie") ?? "";
    expect(cookie).toContain(`site_access=${accessToken(PASSWORD)}`);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/Secure/);
    expect(cookie).toMatch(/SameSite=Lax/);
  });

  it("limits wrong tries per address, then lets them try again after a minute", async () => {
    for (let i = 0; i < 10; i++) expect((await login("wrong-wrong-wrong", "9.9.9.9")).status).toBe(401);
    expect((await login(PASSWORD, "9.9.9.9")).status).toBe(429);
    expect((await login(PASSWORD, "8.8.8.8")).status).toBe(303);
    clock += 61_000;
    expect((await login(PASSWORD, "9.9.9.9")).status).toBe(303);
  });

  it("with the cookie: serves the app and sends /api/* to the API without the prefix", async () => {
    const page = await fetch(`${base}/`, { headers: withCookie });
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("app");
    expect(page.headers.get("cache-control")).toBe("no-cache");
    expect(await (await fetch(`${base}/admin`, { headers: withCookie })).text()).toContain("admin");
    const sw = await fetch(`${base}/sw.js`, { headers: withCookie });
    expect(sw.headers.get("content-type")).toContain("javascript");
    expect(sw.headers.get("cache-control")).toBe("no-cache");
    const asset = await fetch(`${base}/assets/main-abc.js`, { headers: withCookie });
    expect(asset.headers.get("cache-control")).toContain("immutable");
    const api = await fetch(`${base}/api/accounts?x=1`, { headers: withCookie });
    expect(await api.json()).toEqual({ path: "/accounts" });
    expect(seen).toContain("GET /accounts");
  });

  it("never serves files outside the app folder", async () => {
    expect(fileFor(dist, "/../secret-outside.txt")).toBe(join(dist, "secret-outside.txt"));
    expect(fileFor(dist, "/%2e%2e/secret-outside.txt")).toBe(join(dist, "secret-outside.txt"));
    expect(fileFor(dist, "/%E0%A4%A")).toBeNull();
    for (const path of ["/../secret-outside.txt", "/%2e%2e/secret-outside.txt", "/assets/../../secret-outside.txt"]) {
      const res = await fetch(`${base}${path}`, { headers: withCookie });
      expect(res.status).toBe(404);
    }
    expect((await fetch(`${base}/missing.js`, { headers: withCookie })).status).toBe(404);
    expect((await fetch(`${base}/`, { method: "POST", headers: withCookie })).status).toBe(405);
  });

  it("an old cookie stops working when the password changes", () => {
    expect(accessToken(PASSWORD)).not.toBe(accessToken("another-password-here"));
  });
});

describe("real mode without a shared password", () => {
  it("real mode with a password: the page never calls it a demo or test money", async () => {
    const real = createSite({ password: PASSWORD, distDir: dist, handler, live: true });
    const srv = createServer((req, res) => void real(req, res));
    await new Promise<void>((done) => srv.listen(0, "127.0.0.1", done));
    try {
      const page = await fetch(`http://127.0.0.1:${(srv.address() as AddressInfo).port}/`);
      const text = await page.text();
      expect(page.status).toBe(401);
      expect(text).toContain("<title>Voice Finance</title>");
      expect(text).not.toMatch(/demo|test money|prototype/i);
    } finally {
      await new Promise<void>((done) => srv.close(() => done()));
    }
  });

  it("serves the app and the API with no password page; sign-in is the only gate", async () => {
    const open = createSite({ password: null, distDir: dist, handler });
    const s = createServer((req, res) => void open(req, res));
    await new Promise<void>((done) => s.listen(0, "127.0.0.1", done));
    const at = `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
    try {
      expect(await (await fetch(`${at}/`)).text()).toContain("app");
      expect((await fetch(`${at}/api/accounts`)).status).toBe(200);
      // There is no password to give, so the password form isn't there.
      expect((await fetch(`${at}/__access`, { method: "POST", body: "password=x" })).status).toBe(405);
    } finally {
      await new Promise<void>((done) => s.close(() => done()));
    }
  });
});
