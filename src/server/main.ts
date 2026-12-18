/**
 * Development API server:  npm run api
 *
 * NOT FOR PRODUCTION. Sign-in: phone + one-time code (shown on screen: no SMS
 * provider yet) gives a session; the dev token (random, or VF_DEV_TOKEN) still
 * works for tools and the Vite proxy. The real identity provider is not decided.
 * Providers are the in-memory mocks, so their state (quotes, approvals,
 * balances) resets on restart while the database keeps its records.
 */

import { mkdirSync } from "node:fs";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { dirname } from "node:path";
import { openDatabase } from "../db/index.js";
import { sessionAuthenticator } from "./auth.js";
import { DEMO_USER, seedDemoData } from "./dev.js";
import { demoApi } from "./setup.js";
import { serve, type ApiRequest } from "./http.js";

if (process.env.NODE_ENV === "production") {
  console.error("Refusing to start: this development server uses demo sign-in and simulated providers.");
  process.exit(1);
}

const port = Number(process.env.PORT ?? 8787);
const dbPath = process.env.VF_DB ?? "data/dev.db";
mkdirSync(dirname(dbPath), { recursive: true });
const db = openDatabase(dbPath);
seedDemoData(db, new Date());

// VF_DEV_TOKEN lets `npm run dev:full` share one token with the Vite proxy (which adds it to requests).
const fixed = process.env.VF_DEV_TOKEN;
if (fixed !== undefined && fixed.length < 32) {
  console.error("VF_DEV_TOKEN must be at least 32 characters.");
  process.exit(1);
}
const token = fixed ?? randomBytes(24).toString("base64url");
// A signed-in session (phone + code), or the dev token the Vite proxy adds when there is none.
const session = sessionAuthenticator(db);
const authenticate = (request: ApiRequest): string | null => session(request) ?? devToken(request);
const devToken = (request: ApiRequest): string | null => {
  const given = Buffer.from((request.headers.authorization ?? "").replace(/^Bearer /, ""));
  const expected = Buffer.from(token);
  return given.length === expected.length && timingSafeEqual(given, expected) ? DEMO_USER : null;
};


const { handler, status } = await demoApi(db, authenticate);
await serve(handler, port);
console.log(`Development API on http://127.0.0.1:${port}  (database: ${dbPath})`);
console.log(fixed ? "Demo sign-in token: from VF_DEV_TOKEN" : `Demo sign-in token (new each start): ${token}`);
for (const line of status) console.log(line);
console.log("Not for production. Other providers are simulated; no real money moves.");
