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
import { z } from "zod";
import { AGENT_NETWORKS, createLedger, setFloatAlert } from "../agent.js";
import { AccountRepository, AgentRepository, openDatabase, TransactionRepository } from "../db/index.js";
import { cedis, pesewas } from "../money.js";
import { DEMO_PROVIDERS } from "../provider/demo-data.js";
import { calculateFee, MockProvider } from "../provider/mock.js";
import { createApi } from "./api.js";
import { badRequest, json, problem, Router, serve, type ApiRequest, type Handler } from "./http.js";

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

// The demo user is also a registered agent (DEMO commission rates; real rates depend on network agreements).
const agents = new AgentRepository(db);
if (!agents.agentIdForUser(DEMO_USER)) {
  const commission = { basisPoints: 50, min: pesewas(10), max: cedis(5) };
  let ledger = createLedger({
    floats: { mtn: cedis(8_500), telecel: cedis(3_200), at: cedis(450) },
    cash: cedis(6_000),
    commissionSchedule: { mtn: commission, telecel: commission, at: commission },
  });
  ledger = setFloatAlert(setFloatAlert(ledger, "telecel", cedis(500)), "at", cedis(500));
  agents.createAgent("demo-agent", DEMO_USER, ledger, now);
}

const providers = Object.fromEntries(DEMO_PROVIDERS.map((c) => [c.providerId, new MockProvider(c)]));
const token = randomBytes(24).toString("base64url");
const authenticate = (request: ApiRequest): string | null => {
  const given = Buffer.from((request.headers.authorization ?? "").replace(/^Bearer /, ""));
  const expected = Buffer.from(token);
  return given.length === expected.length && timingSafeEqual(given, expected) ? DEMO_USER : null;
};

/** Dev: what networks report at reconciliation ("matches", or a simulated problem). */
let floatReport: "matches" | "mtn_short" | "at_unreachable" = "matches";
const api = createApi({
  db,
  providers,
  authenticate,
  transferFee: (providerId, amount) => {
    const config = DEMO_PROVIDERS.find((p) => p.providerId === providerId);
    if (!config) throw new Error(`Unknown provider ${providerId}`);
    return calculateFee(amount, config.fee);
  },
  reportedFloats: async (_agentId, ledger) => {
    const reported = Object.fromEntries(AGENT_NETWORKS.map((n) => [n, ledger.floats[n]])) as Record<(typeof AGENT_NETWORKS)[number], ReturnType<typeof pesewas> | null>;
    if (floatReport === "mtn_short") reported.mtn = pesewas(ledger.floats.mtn - cedis(50));
    if (floatReport === "at_unreachable") reported.at = null;
    return reported;
  },
});
let eventCounter = 0;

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
  // Money arrives in one of the demo user's accounts: the provider is credited, then rules run.
  .add("POST", "/dev/incoming", async (r) => {
    if (!authenticate(r)) return problem(401, "unauthenticated", "Sign in first.");
    const body = z.strictObject({ account_id: z.string(), amount_minor: z.number().int().positive() }).safeParse(r.body);
    if (!body.success) return badRequest(body.error.issues);
    const account = accounts.accountsOf(DEMO_USER).find((a) => a.id === body.data.account_id);
    const provider = account ? providers[account.providerId] : undefined;
    if (!account || !provider) return problem(404, "account_not_found", "No such account.");
    const balanceAfter = provider.receive(account.providerAccountRef, pesewas(body.data.amount_minor));
    const event = { eventId: `DEV-EVENT-${Date.now()}-${++eventCounter}`, accountId: account.id, amount: pesewas(body.data.amount_minor), balanceAfter, at: new Date().toISOString() };
    const result = api.receiveIncoming(DEMO_USER, event);
    return json(200, { event_id: event.eventId, balance_after_minor: balanceAfter, duplicate: result.duplicate, executions: result.executions });
  })
  // The network confirms or fails an agent's cash-in / cash-out.
  .add("POST", "/dev/agent/transactions/:id/:outcome", async (r, { id, outcome }) => {
    if (!authenticate(r)) return problem(401, "unauthenticated", "Sign in first.");
    if (outcome !== "confirmed" && outcome !== "failed") return problem(404, "not_found", "Use confirmed or failed.");
    const result = api.settleAgentTransaction(id!, outcome, `DEV-AGT-REF-${id!.slice(-6)}`);
    if (!result) return problem(404, "not_found", "No such agent transaction.");
    return result.ok ? json(200, { settled: outcome }) : problem(409, result.error, result.message);
  })
  .add("POST", "/dev/agent/float-report/:mode", async (r, { mode }) => {
    if (!authenticate(r)) return problem(401, "unauthenticated", "Sign in first.");
    if (mode !== "matches" && mode !== "mtn_short" && mode !== "at_unreachable") return problem(404, "not_found", "Use matches, mtn_short or at_unreachable.");
    floatReport = mode;
    return json(200, { float_report: mode });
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

const handler: Handler = (request) => (request.path.startsWith("/dev/") ? dev(request) : api.handler(request));

await serve(handler, port);
console.log(`Development API on http://127.0.0.1:${port}  (database: ${dbPath})`);
console.log(`Demo sign-in token (new each start): ${token}`);
console.log("Not for production. Providers are simulated; no real money moves.");
