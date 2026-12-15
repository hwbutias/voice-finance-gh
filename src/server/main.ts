/**
 * Development API server:  npm run api
 *
 * NOT FOR PRODUCTION. Sign-in uses a random demo token printed at start-up;
 * real sign-in (phone + OTP via an identity provider) is not decided yet.
 * Providers are the in-memory mocks, so their state (quotes, approvals,
 * balances) resets on restart while the database keeps its records.
 */

import { mkdirSync } from "node:fs";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { dirname } from "node:path";
import { AccountRepository, openDatabase, TransactionRepository } from "../db/index.js";
import { DEMO_PROVIDERS } from "../provider/demo-data.js";
import { MockProvider } from "../provider/mock.js";
import { json, problem, Router, serve, type ApiRequest, type Handler } from "./http.js";
import { createPaymentsApi } from "./payments.js";

if (process.env.NODE_ENV === "production") {
  console.error("Refusing to start: this development server uses demo sign-in and simulated providers.");
  process.exit(1);
}

const DEMO_USER = "demo-user";
const port = Number(process.env.PORT ?? 8787);
const dbPath = process.env.VF_DB ?? "data/dev.db";
mkdirSync(dirname(dbPath), { recursive: true });
const db = openDatabase(dbPath);

// Demo user and accounts (masked identifiers are made up for the demo).
const accounts = new AccountRepository(db);
const now = new Date();
if (!accounts.getUser(DEMO_USER)) {
  accounts.addUser({ id: DEMO_USER, displayName: "Akua", preferredLanguage: "en" }, now);
  DEMO_PROVIDERS.forEach((config, i) => {
    for (const account of config.accounts) {
      accounts.linkAccount(
        {
          id: account.id,
          userId: DEMO_USER,
          providerId: config.providerId,
          kind: config.kind,
          displayName: account.displayName,
          identifierMasked: config.kind === "bank" ? `••• ${4050 + i}` : `02${i} ••• 43${i}1`,
          providerAccountRef: account.id,
        },
        now,
      );
    }
  });
}

const providers = Object.fromEntries(DEMO_PROVIDERS.map((c) => [c.providerId, new MockProvider(c)]));
const token = randomBytes(24).toString("base64url");
const authenticate = (request: ApiRequest): string | null => {
  const given = Buffer.from((request.headers.authorization ?? "").replace(/^Bearer /, ""));
  const expected = Buffer.from(token);
  return given.length === expected.length && timingSafeEqual(given, expected) ? DEMO_USER : null;
};

const payments = createPaymentsApi({ db, providers, authenticate });

// Dev-only: stand in for the user answering the provider's prompt, and for the network settling.
const transactions = new TransactionRepository(db);
const dev = new Router()
  .add("POST", "/dev/transactions/:id/approve", async (r, { id }) => answer(r, id!, "approve"))
  .add("POST", "/dev/transactions/:id/decline", async (r, { id }) => answer(r, id!, "decline"))
  .add("POST", "/dev/transactions/:id/settle/:outcome", async (r, { id, outcome }) => {
    if (!authenticate(r)) return problem(401, "unauthenticated", "Sign in first.");
    const tx = transactions.get(id!);
    const context = transactions.getContext(id!);
    if (!tx?.transaction.providerReference || !context || (outcome !== "successful" && outcome !== "failed")) return problem(404, "not_found", "Nothing to settle.");
    providers[context.providerId]?.settle(tx.transaction.providerReference, outcome);
    return json(200, { settled: outcome });
  })
  .handler();

function answer(r: ApiRequest, id: string, action: "approve" | "decline") {
  if (!authenticate(r)) return problem(401, "unauthenticated", "Sign in first.");
  const context = transactions.getContext(id);
  const provider = context ? providers[context.providerId] : undefined;
  if (!context?.authorisationId || !provider) return problem(404, "not_found", "No approval is waiting for this payment.");
  if (action === "approve") provider.approveAuthorisation(context.authorisationId);
  else provider.declineAuthorisation(context.authorisationId);
  return json(200, { [action === "approve" ? "approved" : "declined"]: true });
}

const handler: Handler = (request) => (request.path.startsWith("/dev/") ? dev(request) : payments(request));

await serve(handler, port);
console.log(`Development API on http://127.0.0.1:${port}  (database: ${dbPath})`);
console.log(`Demo sign-in token (new each start): ${token}`);
console.log("Not for production. Providers are simulated; no real money moves.");
