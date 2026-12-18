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
import { claudeInterpreterFromEnv } from "./claude-interpreter.js";
import { createDemoInterpreter } from "./demo-interpreter.js";
import { sessionAuthenticator } from "./auth.js";
import { createDevServer, DEMO_USER, seedDemoData } from "./dev.js";
import { momoConfigForDev } from "../provider/momo-sandbox.js";
import { MtnMomoProvider } from "../provider/mtn-momo.js";
import { sqliteMomoPaymentStore } from "../provider/momo-store.js";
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


// Claude only when a key is set (this uses API credits). Otherwise the free keyword
// stand-in, unless VF_ASSISTANT=off. The keyword rules never call any service.
const interpreter = claudeInterpreterFromEnv() ?? (process.env.VF_ASSISTANT === "off" ? undefined : createDemoInterpreter());
// MTN MoMo sandbox, only when its subscription keys are set (MOMO_COLLECTION_KEY, MOMO_DISBURSEMENT_KEY).
// Sandbox money is test money; production needs MTN onboarding and server secrets.
let momo: MtnMomoProvider | null = null;
try {
  const config = await momoConfigForDev(process.env, { log: console.log });
  if (config && config.targetEnvironment !== "sandbox") throw new Error("This development server only connects to MTN's sandbox.");
  // Payments in progress are kept in the database, so a restart mid-payment loses nothing.
  momo = config ? new MtnMomoProvider({ ...config, store: sqliteMomoPaymentStore(db) }) : null;
} catch (error) {
  console.error(`MTN MoMo sandbox not connected: ${error instanceof Error ? error.message : String(error)}`);
}
const live = momo ? { [(await momo.getCapabilities()).providerId]: momo } : {};
const { handler } = createDevServer(db, authenticate, { interpreter, live });
await serve(handler, port);
console.log(`Development API on http://127.0.0.1:${port}  (database: ${dbPath})`);
console.log(fixed ? "Demo sign-in token: from VF_DEV_TOKEN" : `Demo sign-in token (new each start): ${token}`);
console.log(
  !interpreter
    ? "Text assistant: off (VF_ASSISTANT=off)."
    : interpreter.kind === "ai"
      ? "Text assistant: Claude (uses API credits; refusal fallbacks on)."
      : "Text assistant: demo keyword rules (no AI, no cost). Set ANTHROPIC_API_KEY to use Claude.",
);
console.log(momo ? "MTN MoMo sandbox: connected (test money only; add it under Accounts)." : "MTN MoMo sandbox: not set up (set MOMO_COLLECTION_KEY and MOMO_DISBURSEMENT_KEY).");
console.log("Not for production. Other providers are simulated; no real money moves.");
