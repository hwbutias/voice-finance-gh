/**
 * Hosted TEST site (decision 8: Render for testing on real phones):  npm start
 *
 * One server for the built app (app/dist) and the API (under /api). Still a prototype:
 * simulated providers, test money only, sign-in codes shown on screen. So the whole site sits
 * behind a shared password (SITE_PASSWORD, at least 12 characters): only people given it can
 * open anything. Entering it sets a cookie for 30 days. There is no demo token here; every
 * API call needs a signed-in session.
 *
 * Environment: SITE_PASSWORD (required), PORT, VF_DB (database file), PUBLIC_URL,
 * VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY (push identity; keep them stable across restarts),
 * and optionally the MTN sandbox keys (MOMO_*).
 * Backups (decision 8, docs/DEPLOY-GHANA.md): VF_BACKUP_DIR and VF_BACKUP_KEY turn on an encrypted
 * backup every day at VF_BACKUP_HOUR (Ghana time, default 1 = 01:00), keeping VF_BACKUP_KEEP (30).
 * Off-site copy (a host with no lasting disk, e.g. Render's free plan): VF_OFFSITE_GITHUB_REPO,
 * VF_OFFSITE_GITHUB_TOKEN and VF_BACKUP_KEY keep an encrypted copy on a private GitHub repository,
 * restored at start when the database file is missing (src/db/offsite.ts).
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { dirname, extname, join, normalize, resolve, sep } from "node:path";
import { openDatabase, type Database } from "../db/index.js";
import { sessionAuthenticator } from "./auth.js";
import { seedDemoData } from "./dev.js";
import type { Handler } from "./http.js";
import { respond } from "./http.js";
import { assistantAndSpeech, demoApi, prelaunchMomo } from "./setup.js";
import { pesewas } from "../money.js";
import { createLiveApi, hasDemoData, invitedPhones, isPrelaunch, liveProblems, liveProviderProblems, liveServicesFromEnv } from "./live.js";
import { scheduleRetention } from "../db/retention.js";
import { backupKey, keyFingerprint, scheduleBackups } from "../db/backup.js";
import { githubReleaseStore, restoreIfMissing, startOffsiteSync, type OffsiteStore } from "../db/offsite.js";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".apk": "application/vnd.android.package-archive",
};

/** Sent with every page and file (the pages also carry their own Content-Security-Policy). */
const SECURITY_HEADERS = {
  "Content-Security-Policy": "frame-ancestors 'none'",
  "Strict-Transport-Security": "max-age=31536000",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Permissions-Policy": "microphone=(self), camera=(self), geolocation=()",
};

const COOKIE = "site_access";
const WINDOW_MS = 60_000;
const TRIES_PER_WINDOW = 10;

/** password null: no shared-password gate (real mode, where sign-in is limited to invited numbers). */
export type SiteOptions = {
  password: string | null;
  distDir: string;
  handler: Handler;
  now?: () => number;
  /** Real mode: the password page must not call it a demo or test money. */
  live?: boolean;
};

/** The cookie value that proves the password was given (changes if the password changes). */
export const accessToken = (password: string) => createHmac("sha256", password).update("site-access-v1").digest("base64url");

const same = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

function cookie(req: IncomingMessage, name: string): string | null {
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return null;
}

const GATE_PAGE = (wrong: boolean, live: boolean) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'">
<title>${live ? "Voice Finance" : "Voice Finance demo"}</title>
<style>
*{box-sizing:border-box}
html,body{height:100%;margin:0}
body{font:16px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;color:#eef4ff;display:grid;place-items:center;padding:24px;
background:radial-gradient(120% 60% at 50% 10%,#0b2a6b 0%,#080d25 50%,#02040b 100%)}
main{width:100%;max-width:22rem;text-align:center}
.orb{width:96px;height:96px;margin:0 auto 28px;border-radius:50%;
background:radial-gradient(circle at 34% 28%,#fff 0%,#9be8ff 10%,#2f8cff 34%,#1a2fb8 62%,#0b0f3a 100%);
box-shadow:0 0 36px 6px rgba(47,140,255,.5),0 0 90px 20px rgba(80,90,255,.28),inset -14px -18px 32px rgba(150,70,255,.55)}
h1{font-size:1.75rem;margin:0 0 .4rem;font-weight:600;letter-spacing:-.01em}
p{margin:0 0 1.4rem;color:#a3b2d6}
label{display:block;text-align:left;font-size:.9rem;color:#a3b2d6}
input{display:block;width:100%;margin-top:.4rem;font-size:1rem;padding:.85rem 1rem;border-radius:16px;color:#eef4ff;
background:#0f1638;border:1px solid rgba(127,216,255,.3);outline:none}
input:focus{border-color:#00d9ff;box-shadow:0 0 0 3px rgba(0,217,255,.25)}
button{margin-top:1rem;width:100%;min-height:52px;font-size:1rem;font-weight:600;color:#fff;border:0;border-radius:26px;cursor:pointer;
background:linear-gradient(90deg,#1463f3,#853bff);box-shadow:0 0 24px -4px rgba(23,107,255,.7)}
button:focus-visible{outline:2px solid #00d9ff;outline-offset:3px}
.err{color:#ff8a9a;margin:0 0 1rem}
</style></head>
<body><main>
<div class="orb" aria-hidden="true"></div>
<h1>${live ? "Voice Finance" : "Voice Finance demo"}</h1>
<p>${live ? "Enter the password you were given." : "A demo: sample accounts and test money only, never real money. Enter the password you were given."}</p>
${wrong ? '<p role="alert" class="err">That password isn\'t right.</p>' : ""}
<form method="post" action="/__access">
<label>Password<input type="password" name="password" autocomplete="current-password" required></label>
<button type="submit">Open</button>
</form></main></body></html>`;

/** Turns a URL path into a file inside dist, or null (never outside it). */
export function fileFor(distDir: string, pathname: string): string | null {
  let path: string;
  try {
    path = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (path === "/" || path === "/index.html") return join(distDir, "index.html");
  if (path === "/admin" || path === "/admin.html") return join(distDir, "admin.html");
  const full = resolve(distDir, "." + normalize(path));
  if (!full.startsWith(resolve(distDir) + sep)) return null;
  return full;
}

export function createSite(options: SiteOptions) {
  const now = options.now ?? Date.now;
  const token = options.password === null ? null : accessToken(options.password);
  const tries = new Map<string, { count: number; since: number }>();

  const send = (res: ServerResponse, status: number, type: string, body: string | Buffer, extra: Record<string, string> = {}) => {
    res.writeHead(status, { "Content-Type": type, "Content-Length": Buffer.byteLength(body), ...SECURITY_HEADERS, ...extra });
    res.end(body);
  };

  const secure = (req: IncomingMessage) => req.headers["x-forwarded-proto"] === "https";

  async function gate(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const ip = String(req.headers["x-forwarded-for"] ?? req.socket.remoteAddress ?? "").split(",")[0]!.trim();
    const t = tries.get(ip);
    const recent = t && now() - t.since < WINDOW_MS ? t : { count: 0, since: now() };
    if (recent.count >= TRIES_PER_WINDOW) return send(res, 429, "text/plain; charset=utf-8", "Too many tries. Wait a minute.");
    let body = "";
    for await (const chunk of req) {
      body += String(chunk);
      if (body.length > 1000) return send(res, 413, "text/plain; charset=utf-8", "Too long.");
    }
    const given = new URLSearchParams(body).get("password") ?? "";
    if (options.password === null || !same(given, options.password)) {
      tries.set(ip, { count: recent.count + 1, since: recent.since });
      return send(res, 401, "text/html; charset=utf-8", GATE_PAGE(true, options.live === true), { "Cache-Control": "no-store" });
    }
    tries.delete(ip);
    const flags = `Path=/; Max-Age=${30 * 24 * 3600}; HttpOnly; SameSite=Lax${secure(req) ? "; Secure" : ""}`;
    res.writeHead(303, { Location: "/", "Set-Cookie": `${COOKIE}=${token}; ${flags}`, ...SECURITY_HEADERS });
    res.end();
  }

  function file(req: IncomingMessage, res: ServerResponse, pathname: string): void {
    const path = fileFor(options.distDir, pathname);
    let data: Buffer | null = null;
    if (path) {
      try {
        if (statSync(path).isFile()) data = readFileSync(path);
      } catch {
        data = null;
      }
    }
    if (!data || !path) return send(res, 404, "text/plain; charset=utf-8", "Not found.");
    // Hashed asset names never change content; pages and the service worker must always be fresh.
    const cache = pathname.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache";
    const head = req.method === "HEAD";
    res.writeHead(200, { "Content-Type": TYPES[extname(path)] ?? "application/octet-stream", "Content-Length": data.length, "Cache-Control": cache, ...SECURITY_HEADERS });
    res.end(head ? undefined : data);
  }

  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.pathname === "/healthz") return send(res, 200, "text/plain; charset=utf-8", "ok");
    if (url.pathname === "/__access" && req.method === "POST" && token !== null) return gate(req, res);
    // Hubtel's payment results and the owner's SMS phone reach the API without the site password
    // (no cookie there; the SMS phone has its own pairing key).
    const allowed = token === null || url.pathname.startsWith("/api/hubtel/callback/") || url.pathname.startsWith("/api/gateway/sms/") || same(cookie(req, COOKIE) ?? "", token);
    if (!allowed) {
      if (url.pathname.startsWith("/api/")) return send(res, 401, "application/json; charset=utf-8", JSON.stringify({ error: "site_locked", message: "Open the site and enter its password first." }));
      return send(res, 401, "text/html; charset=utf-8", GATE_PAGE(false, options.live === true), { "Cache-Control": "no-store" });
    }
    if (url.pathname.startsWith("/api/")) return respond(options.handler, req, res, "/api");
    if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, "text/plain; charset=utf-8", "Method not allowed.");
    return file(req, res, url.pathname);
  };
}

async function main() {
  // VF_MODE=live: real providers only (live.ts). Anything else: the password-protected test site.
  const live = process.env.VF_MODE === "live";
  const password = process.env.SITE_PASSWORD ?? "";
  if (!live && password.length < 12) {
    console.error("Refusing to start: set SITE_PASSWORD (at least 12 characters). This prototype must not be open to everyone.");
    process.exit(1);
  }
  if (live && password !== "" && password.length < 12) {
    console.error("Refusing to start: SITE_PASSWORD is optional in real mode, but if set it needs at least 12 characters.");
    process.exit(1);
  }
  const dbPath = process.env.VF_DB ?? (live ? "data/live.db" : "data/site.db");
  mkdirSync(dirname(dbPath), { recursive: true });
  // Off-site copy (a server with no lasting disk): restore the newest copy before opening the
  // database. If the store can't be reached, refuse to start rather than start empty and later
  // upload an empty database over the good copy.
  let offsite: { store: OffsiteStore; key: Buffer } | null = null;
  const offsiteStatus: string[] = [];
  if (process.env.VF_OFFSITE_GITHUB_REPO) {
    try {
      const key = backupKey(process.env.VF_BACKUP_KEY);
      const store = githubReleaseStore({ repo: process.env.VF_OFFSITE_GITHUB_REPO.trim(), token: process.env.VF_OFFSITE_GITHUB_TOKEN ?? "" });
      const { note } = await restoreIfMissing(dbPath, store, key);
      offsite = { store, key };
      offsiteStatus.push(`Off-site copy: ${store.name} every ${offsiteMinutes()} minutes when data changes, and on stop (key ${keyFingerprint(key)}); at start: ${note}.`);
    } catch (error) {
      console.error(`Refusing to start: the off-site copy is set but ${error instanceof Error ? error.message : String(error)}`);
      process.exit(1);
    }
  }
  const db: Database = openDatabase(dbPath);
  if (offsite) {
    const sync = startOffsiteSync(db, offsite.store, offsite.key, { minutes: offsiteMinutes() });
    // Render (and most hosts) send SIGTERM before a restart or redeploy: save once more, then stop.
    let stopping = false;
    const stop = (signal: string) => {
      if (stopping) return;
      stopping = true;
      console.log(`${signal}: saving the off-site copy before stopping.`);
      const deadline = setTimeout(() => process.exit(0), 25_000);
      void sync.flush().finally(() => {
        clearTimeout(deadline);
        process.exit(0);
      });
    };
    process.once("SIGTERM", () => stop("SIGTERM"));
    process.once("SIGINT", () => stop("SIGINT"));
  }
  let handler: Handler;
  let status: string[];
  if (live) {
    let services = await liveServicesFromEnv(process.env, db);
    // MTN's test system (test money) only when asked for by name: never on the public site.
    if (isPrelaunch(process.env) && process.env.VF_MTN_SANDBOX === "1" && Object.keys(services.providers).length === 0) {
      const momo = await prelaunchMomo(process.env, db);
      if (momo) services = { ...services, providers: { [momo.id]: { adapter: momo.adapter, fee: () => pesewas(0) } } };
    }
    const problems = [...liveProblems(process.env, services), ...(await liveProviderProblems(services))];
    const liveDist = resolve(process.env.VF_DIST ?? "app/dist-live");
    if (!existsLiveApp(liveDist)) problems.push(`${liveDist} has no real-mode app. Build it with: npm run build:live`);
    if (hasDemoData(db)) problems.push(`${dbPath} holds development demo data. Real mode needs its own database (VF_DB).`);
    if (problems.length) {
      console.error("Refusing to start in real mode. Still needed:");
      for (const p of problems) console.error(`  - ${p}`);
      process.exit(1);
    }
    const shared = assistantAndSpeech(process.env);
    const liveApi = createLiveApi(db, sessionAuthenticator(db), services, { env: process.env, ...shared });
    handler = liveApi.handler;
    // Hubtel: approvals still waiting after five minutes are checked with Hubtel every minute,
    // so a payment the sender approved is finished even if they closed the app.
    let reconciling = false;
    setInterval(() => {
      if (reconciling) return;
      reconciling = true;
      liveApi
        .reconcileApprovals()
        .then((r) => r.checked && console.log(`Checked ${r.checked} payment(s) waiting for approval.`))
        .catch((error: unknown) => console.error("Checking payments waiting for approval failed:", error instanceof Error ? error.message : String(error)))
        .finally(() => (reconciling = false));
    }, 60_000).unref();
    // Money reminders: checked every minute and once now (catching up after a restart, never more
    // than a day late). The owner's SMS phone keeps the free server awake, so minutes are kept.
    const reminders = () =>
      void liveApi
        .sendReminders()
        .then((n) => n && console.log(`Sent ${n} money reminder(s).`))
        .catch((error: unknown) => console.error("Sending money reminders failed:", error instanceof Error ? error.message : String(error)));
    reminders();
    setInterval(reminders, 60_000).unref();
    if (process.env.VF_RETENTION !== "off") scheduleRetention(db);
    status = [
      ...(isPrelaunch(process.env) ? ["Before launch (VF_PRELAUNCH=1): behind SITE_PASSWORD; codes on screen without SMS; no payment partner until Hubtel (sending opens the person's MoMo menu)."] : []),
      `Real mode: SMS by ${services.sms?.name ?? "none (codes shown on screen)"}; providers ${Object.keys(services.providers).join(", ")}; ${invitedPhones(process.env.VF_INVITED_PHONES).phones.size} invited numbers.`,
      ...shared.status,
    ];
  } else {
    seedDemoData(db, new Date());
    // Signed-in sessions only (phone + code); no demo token on a hosted site.
    ({ handler, status } = await demoApi(db, sessionAuthenticator(db)));
  }
  // Encrypted daily backups, when a backup folder is set. A folder without a valid key stops the
  // start: a server that silently isn't backing up is worse than one that won't start.
  const backupDir = process.env.VF_BACKUP_DIR;
  if (backupDir) {
    let key: Buffer;
    try {
      key = backupKey(process.env.VF_BACKUP_KEY);
    } catch (error) {
      console.error(`Refusing to start: ${error instanceof Error ? error.message : String(error)}`);
      process.exit(1);
    }
    const hour = Number(process.env.VF_BACKUP_HOUR ?? 1);
    scheduleBackups(db, backupDir, key, { hour, keep: Number(process.env.VF_BACKUP_KEEP ?? 30) });
    status.push(`Backups: daily at ${String(hour).padStart(2, "0")}:00 Ghana time into ${backupDir} (key ${keyFingerprint(key)}).`);
  } else {
    status.push("Backups: off (set VF_BACKUP_DIR and VF_BACKUP_KEY; see docs/DEPLOY-GHANA.md).");
  }
  status.push(...offsiteStatus);
  // Real mode serves its own build of the app (VITE_LIVE=1): no demo controls, labels or sample data.
  const distDir = resolve(process.env.VF_DIST ?? (live ? "app/dist-live" : "app/dist"));
  const site = createSite({ password: live && password === "" ? null : password, distDir, handler, live });
  const port = Number(process.env.PORT ?? 10000);
  createServer((req, res) => void site(req, res)).listen(port, "0.0.0.0", () => {
    console.log(`${live ? "Real-mode site" : "Demo site"} on port ${port} (database: ${dbPath}, app: ${distDir})`);
    for (const line of status) console.log(line);
    console.log(live ? (isPrelaunch(process.env) ? "Real app before launch: no sample data; real money starts when Hubtel is connected." : "Real mode: real providers and real money. No demo data.") : "Prototype: simulated providers, test money only, behind SITE_PASSWORD.");
  });
}

function offsiteMinutes(): number {
  const n = Number(process.env.VF_OFFSITE_MINUTES ?? 10);
  return Number.isFinite(n) && n >= 1 ? n : 10;
}

/** True if dir holds a built app (its index.html). */
function existsLiveApp(dir: string): boolean {
  try {
    return statSync(join(dir, "index.html")).isFile();
  } catch {
    return false;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) void main();
