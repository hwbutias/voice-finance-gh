/**
 * The development server's pieces, shared by `npm run api` (main.ts) and tests:
 * demo data, simulated providers, and /dev routes that stand in for the user
 * on the provider's prompt and for the networks.
 *
 * NOT FOR PRODUCTION.
 */

import type { Chat } from "./groq-chat.js";
import type { Synthesizer, Transcriber } from "../speech/khaya.js";
import type { PushSender } from "./push.js";
import { z } from "zod";
import type { IncomingEvent } from "../automation.js";
import { AGENT_NETWORKS, createLedger, setFloatAlert } from "../agent.js";
import { AccountRepository, AgentRepository, BusinessRepository, InsightsRepository, TransactionRepository, type Database } from "../db/index.js";
import { DEMO_BUSINESS, demoBusiness } from "../business-demo.js";
import { demoMovements } from "../insights-demo.js";
import { cedis, pesewas } from "../money.js";
import { ALL_DEMO_PROVIDERS, DEMO_PROVIDERS } from "../provider/demo-data.js";
import { calculateFee, MockProvider } from "../provider/mock.js";
import type { FinancialProviderAdapter } from "../provider/types.js";
import { maskAccountNumber } from "./accounts.js";
import { createApi } from "./api.js";
import { seedDemoStaff } from "./admin.js";
import type { Interpreter } from "./assistant.js";
import { badRequest, json, problem, Router, type ApiRequest, type Authenticate, type Handler } from "./http.js";
import { parseCashRecipient } from "../cash.js";

export const DEMO_USER = "demo-user";

/** Create the demo user, their accounts and agent profile, once. */
export function seedDemoData(db: Database, now: Date): void {
  seedDemoStaff(db, now);
  const accounts = new AccountRepository(db);
  if (!accounts.getUser(DEMO_USER)) {
    accounts.addUser({ id: DEMO_USER, displayName: "Akua", preferredLanguage: "en" }, now);
    DEMO_PROVIDERS.forEach((config) => {
      for (const account of config.accounts) {
        accounts.linkAccount(
          {
            id: account.id,
            userId: DEMO_USER,
            providerId: config.providerId,
            kind: config.kind,
            displayName: account.displayName,
            identifierMasked: account.number ? maskAccountNumber(account.number) : "•••",
            providerAccountRef: account.id,
          },
          now,
        );
      }
    });
  }

  db.prepare("UPDATE users SET phone_e164 = ? WHERE id = ? AND phone_e164 IS NULL").run(DEMO_PHONE, DEMO_USER);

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

  // And four months of DEMO statement history for Insights (INS-001).
  const insights = new InsightsRepository(db);
  if (!insights.hasLines(DEMO_USER)) for (const m of demoMovements(now)) insights.addLine(DEMO_USER, m, "demo");

  // And has a small business with two weeks of DEMO sales and expenses (BIZ-001).
  const business = new BusinessRepository(db);
  if (!business.profileForUser(DEMO_USER)) {
    const profile = business.saveProfile(DEMO_USER, "demo-business", DEMO_BUSINESS, now);
    const demo = demoBusiness(now);
    for (const m of demo.staff) business.addMember(profile.id, m);
    for (const c of demo.customers) business.addCustomer(profile.id, c);
    for (const invoice of demo.invoices.slice().reverse()) business.addInvoice(profile.id, invoice);
    for (const entry of demo.entries) business.add(profile.id, entry);
  }

}

/** The demo user's phone: signing in with it opens the demo data. Any other number starts an empty profile. */
export const DEMO_PHONE = "+233244123456";

export function createDevServer(
  db: Database,
  authenticate: Authenticate,
  options: {
    now?: () => Date;
    interpreter?: Interpreter | undefined;
    chat?: Chat | undefined;
    newCode?: () => string;
    /** Real provider connections (such as the MTN MoMo sandbox), offered next to the simulated ones. */
    live?: Record<string, FinancialProviderAdapter>;
    /** Delivers web push messages (tests use a stand-in). */
    pushSender?: PushSender;
    env?: NodeJS.ProcessEnv;
    /** Twi speech to text (Khaya), when KHAYA_API_KEY is set. */
    transcriber?: Transcriber | null;
    /** The Twi voice (Khaya), when KHAYA_API_KEY is set. */
    synthesizer?: Synthesizer | null;
  } = {},
) {
  const accounts = new AccountRepository(db);
  const now = options.now ?? (() => new Date());
  // Includes a provider the demo user hasn't linked yet, so "Add an account" has something to find.
  const providers = Object.fromEntries(ALL_DEMO_PROVIDERS.map((c) => [c.providerId, new MockProvider(c)]));
  // Automatic transfers move money between the user's own accounts at different (simulated) providers.
  for (const provider of Object.values(providers)) provider.connect(providers);
  /** Dev: what networks report at reconciliation ("matches", or a simulated problem). */
  let floatReport: "matches" | "mtn_short" | "at_unreachable" = "matches";
  const live = options.live ?? {};
  const api = createApi({
    db,
    providers: { ...providers, ...live },
    authenticate,
    ...(options.now ? { now: options.now } : {}),
    interpreter: options.interpreter,
    chat: options.chat,
    revealCode: true, // no SMS provider in development: the app shows the code, labelled DEMO
    ...(options.newCode ? { newCode: options.newCode } : {}),
    ...(options.pushSender ? { pushSender: options.pushSender } : {}),
    ...(options.env ? { env: options.env } : {}),
    transcriber: options.transcriber ?? null,
    synthesizer: options.synthesizer ?? null,
    transferFee: (providerId, amount) => {
      // The MTN sandbox reports no fee (its quotes say 0); real fees come from the agreement with the provider.
      if (live[providerId]) return pesewas(0);
      const config = ALL_DEMO_PROVIDERS.find((p) => p.providerId === providerId);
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
  const agents = new AgentRepository(db);
  /** Each user's last "money arrived" notice, so it can be sent again (providers do resend). */
  const lastEvents = new Map<string, IncomingEvent>();

  // Dev-only: stand in for the user answering the provider's prompt, and for the network settling.
  const transactions = new TransactionRepository(db);
  /** Dev routes still only touch the signed-in user's own payments. */
  const owner = (r: ApiRequest, id: string) => {
    const userId = authenticate(r);
    return userId !== null && transactions.get(id)?.userId === userId;
  };
  const dev = new Router()
    .add("POST", "/dev/transactions/:id/approve", async (r, { id }) => answer(r, id!, "approve"))
    .add("POST", "/dev/transactions/:id/decline", async (r, { id }) => answer(r, id!, "decline"))
    .add("POST", "/dev/transactions/:id/settle/:outcome", async (r, { id, outcome }) => {
      if (!owner(r, id!)) return problem(404, "not_found", "No such payment.");
      const tx = transactions.get(id!);
      const context = transactions.getContext(id!);
      if (!tx?.transaction.providerReference || !context || (outcome !== "successful" && outcome !== "failed")) return problem(404, "not_found", "Nothing to settle.");
      providers[context.providerId]?.settle(tx.transaction.providerReference, outcome);
      return json(200, { settled: outcome });
    })
    // CASH-001: the agent sends the user's cash deposit from their float (approved on the agent's
    // own phone). The money arrives in the user's wallet once the network confirms.
    .add("POST", "/dev/cash/:id/agent-sends", async (r, { id }) => {
      if (!owner(r, id!)) return problem(404, "not_found", "No such payment.");
      const stored = transactions.get(id!)!;
      const cash = parseCashRecipient(stored.transaction.details.recipientId);
      const context = transactions.getContext(id!);
      const provider = context ? providers[context.providerId] : undefined;
      const account = accounts.allAccountsOf(stored.userId, now()).find((a) => a.id === stored.transaction.details.sourceAccountId);
      if (cash?.kind !== "cash_in" || !provider || !account) return problem(404, "not_found", "No such cash deposit.");
      if (stored.transaction.status !== "awaiting_authentication") return problem(409, "event_not_allowed", "Confirm the deposit details first.");
      const sent = provider.agentDeposit(id!, account.providerAccountRef, stored.transaction.details.amount);
      transactions.recordCallback(id!, { providerReference: sent.providerReference, status: sent.status, channel: "submit_response", receivedAt: now().toISOString() });
      let latest = transactions.apply(id!, { type: "authorisation_approved", authorisationReference: `AGENT-${cash.agentCode}` }, now());
      if (latest.ok) latest = transactions.apply(id!, { type: "submitted", providerReference: sent.providerReference }, now());
      if (latest.ok) latest = transactions.apply(id!, { type: "provider_status", status: sent.status, providerReference: sent.providerReference }, now());
      return latest.ok ? json(200, { status: latest.value.transaction.status }) : problem(409, latest.error, latest.message);
    })
    // How the provider answers the next submission of this payment (successful, failed, pending, unknown).
    .add("POST", "/dev/transactions/:id/next-outcome", async (r, { id }) => {
      if (!owner(r, id!)) return problem(404, "not_found", "No such payment.");
      const body = z.strictObject({ outcome: z.enum(["successful", "failed", "pending", "unknown"]) }).safeParse(r.body);
      if (!body.success) return badRequest(body.error.issues);
      const context = transactions.getContext(id!);
      const provider = context ? providers[context.providerId] : undefined;
      if (!provider) return problem(404, "not_found", "No such payment.");
      provider.queueOutcome(body.data.outcome);
      return json(200, { next_outcome: body.data.outcome });
    })
    // Money arrives in one of the demo user's accounts: the provider is credited, then rules run.
    .add("POST", "/dev/incoming", async (r) => {
      const userId = authenticate(r);
      if (!userId) return problem(401, "unauthenticated", "Sign in first.");
      const body = z
        .strictObject({ account_id: z.string(), amount_minor: z.number().int().positive(), balance_after_minor: z.number().int().min(0).optional() })
        .safeParse(r.body);
      if (!body.success) return badRequest(body.error.issues);
      const account = accounts.accountsOf(userId, now()).find((a) => a.id === body.data.account_id);
      if (account && live[account.providerId]) {
        // A real provider (MTN's sandbox): no money is moved here. This only simulates the notice
        // a provider would send, with the balance stated by the tester (MTN's API sends neither
        // for a customer's wallet).
        if (body.data.balance_after_minor === undefined) return problem(400, "balance_required", "For a real provider's account, say the balance after the money arrived (balance_after_minor).");
      }
      const provider = account && !live[account.providerId] ? providers[account.providerId] : undefined;
      if (!account || (!provider && !live[account.providerId])) return problem(404, "account_not_found", "No such account.");
      const balanceAfter = provider ? provider.receive(account.providerAccountRef, pesewas(body.data.amount_minor)) : pesewas(body.data.balance_after_minor!);
      const event = { eventId: `DEV-EVENT-${Date.now()}-${++eventCounter}`, accountId: account.id, amount: pesewas(body.data.amount_minor), balanceAfter, at: now().toISOString() };
      lastEvents.set(userId, event);
      const result = api.receiveIncoming(userId, event);
      const transfers = await api.runSweeps(userId);
      return json(200, { event_id: event.eventId, balance_after_minor: balanceAfter, duplicate: result.duplicate, executions: result.executions, transfers });
    })
    // The provider sends the same notice again: rules must not run twice.
    .add("POST", "/dev/incoming/resend-last", async (r) => {
      const userId = authenticate(r);
      if (!userId) return problem(401, "unauthenticated", "Sign in first.");
      const event = lastEvents.get(userId);
      if (!event) return problem(404, "not_found", "No notice to resend yet.");
      const result = api.receiveIncoming(userId, event);
      const transfers = await api.runSweeps(userId);
      return json(200, { event_id: event.eventId, balance_after_minor: event.balanceAfter, duplicate: result.duplicate, executions: result.executions, transfers });
    })
    // The network confirms or fails an agent's cash-in / cash-out.
    .add("POST", "/dev/agent/transactions/:id/:outcome", async (r, { id, outcome }) => {
      const userId = authenticate(r);
      if (!userId) return problem(401, "unauthenticated", "Sign in first.");
      if (outcome !== "confirmed" && outcome !== "failed") return problem(404, "not_found", "Use confirmed or failed.");
      // Only the signed-in agent's own transactions.
      const agentId = agents.agentIdForUser(userId);
      if (!agentId || !agents.load(agentId)?.transactions.some((t) => t.id === id)) return problem(404, "not_found", "No such agent transaction.");
      const result = api.settleAgentTransaction(id!, outcome, `DEV-AGT-REF-${id!.slice(-6)}`);
      if (!result) return problem(404, "not_found", "No such agent transaction.");
      return result.ok ? json(200, { settled: outcome }) : problem(409, result.error, result.message);
    })
    // Stand in for the user answering "link this account?" on the provider's own prompt.
    .add("POST", "/dev/account-links/:id/:action", async (r, { id, action }) => {
      const userId = authenticate(r);
      const request = accounts.getLinkRequest(id!);
      if (!userId || request?.userId !== userId || (action !== "approve" && action !== "decline")) return problem(404, "not_found", "No such request.");
      const provider = providers[request.providerId];
      if (!provider) return problem(404, "not_found", "No such request.");
      if (action === "approve") provider.approveLink(request.providerLinkId);
      else provider.declineLink(request.providerLinkId);
      return json(200, { [action === "approve" ? "approved" : "declined"]: true });
    })
    // The provider's permission for an account ends now (to try "Reconnect").
    .add("POST", "/dev/accounts/:id/expire", async (r, { id }) => {
      const userId = authenticate(r);
      if (!userId || !accounts.expireConnection(userId, id!, now())) return problem(404, "not_found", "No such account.");
      return json(200, { expired: true });
    })
    .add("POST", "/dev/agent/float-report/:mode", async (r, { mode }) => {
      if (!authenticate(r)) return problem(401, "unauthenticated", "Sign in first.");
      if (mode !== "matches" && mode !== "mtn_short" && mode !== "at_unreachable") return problem(404, "not_found", "Use matches, mtn_short or at_unreachable.");
      floatReport = mode;
      return json(200, { float_report: mode });
    })
    .handler();

  function answer(r: ApiRequest, id: string, action: "approve" | "decline") {
    if (!owner(r, id)) return problem(404, "not_found", "No such payment.");
    const context = transactions.getContext(id);
    const provider = context ? providers[context.providerId] : undefined;
    if (!context?.authorisationId || !provider) return problem(404, "not_found", "No approval is waiting for this payment.");
    if (action === "approve") provider.approveAuthorisation(context.authorisationId);
    else provider.declineAuthorisation(context.authorisationId);
    return json(200, { [action === "approve" ? "approved" : "declined"]: true });
  }


  const handler: Handler = (request) => (request.path.startsWith("/dev/") ? dev(request) : api.handler(request));
  return { handler, providers, pushSettled: api.pushSettled };
}
