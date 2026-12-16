/** The whole internal API: payments, automation and agent endpoints behind one handler. */

import type { AgentLedger, AgentNetwork } from "../agent.js";
import type { Pesewas } from "../money.js";
import { createAccountsApi } from "./accounts.js";
import { createAdminApi } from "./admin.js";
import { createAuthApi } from "./auth.js";
import { createAgentApi } from "./agent.js";
import { createAssistantApi, type Interpreter } from "./assistant.js";
import { createAutomationApi } from "./automation.js";
import { createBillsApi } from "./bills.js";
import { createBusinessApi } from "./business.js";
import { createInsightsApi } from "./insights.js";
import type { Handler } from "./http.js";
import { createNotificationsApi } from "./notifications.js";
import { createPaymentsApi, type PaymentsDeps } from "./payments.js";
import { createSafetyApi } from "./safety.js";
import { createSweepRunner } from "./sweeps.js";

export type ApiDeps = PaymentsDeps & {
  transferFee: (providerId: string, amount: Pesewas) => Pesewas;
  reportedFloats: (agentId: string, ledger: AgentLedger) => Promise<Record<AgentNetwork, Pesewas | null>>;
  /** The text assistant's AI service; absent means /assistant/* answers 503. */
  interpreter?: Interpreter | undefined;
  /** Development only: sign-in codes come back in the response (no SMS provider yet). */
  revealCode?: boolean;
  newCode?: () => string;
};

export function createApi(deps: ApiDeps) {
  const payments = createPaymentsApi(deps);
  const automation = createAutomationApi(deps);
  const agent = createAgentApi(deps);
  const sweeps = createSweepRunner(deps);
  const assistant = createAssistantApi(deps);
  const manage = createAccountsApi(deps);
  const bills = createBillsApi(deps);
  const notifications = createNotificationsApi(deps);
  const business = createBusinessApi(deps);
  const insights = createInsightsApi(deps);
  const safety = createSafetyApi(deps);
  const auth = createAuthApi(
    { db: deps.db, ...(deps.now ? { now: deps.now } : {}), ...(deps.newCode ? { newCode: deps.newCode } : {}), revealCode: deps.revealCode ?? false },
    deps.authenticate,
  );
  // "/accounts" alone is the payments list; anything under it is account management.
  // ADMIN-001: staff have their own sign-in; customer tokens don't open it.
  const admin = createAdminApi({ db: deps.db, ...(deps.now ? { now: deps.now } : {}), ...(deps.newCode ? { newCode: deps.newCode } : {}), revealCode: deps.revealCode ?? false });
  const handler: Handler = (request) =>
    request.path.startsWith("/admin/")
      ? admin(request)
      : request.path.startsWith("/auth/")
      ? auth(request)
      : request.path === "/notifications" || request.path.startsWith("/notifications/")
        ? notifications(request)
      : request.path.startsWith("/business/")
        ? business(request)
      : request.path === "/safety" || request.path.startsWith("/safety/")
        ? safety(request)
      : request.path.startsWith("/insights/")
        ? insights(request)
      : request.path.startsWith("/bills/") && request.path !== "/bills/prepare" && request.path !== "/bills/routes"
        ? bills(request)
      : request.path.startsWith("/accounts/")
        ? manage(request)
      : request.path.startsWith("/assistant/") ? assistant(request) : request.path.startsWith("/automation/") ? automation.handler(request) : request.path.startsWith("/agent/") ? agent.handler(request) : payments(request);
  return {
    handler,
    /** Provider side: money arrived in a user's account (never called by the app). */
    receiveIncoming: automation.receiveIncoming,
    /** Send the automatic transfers rules have planned (after money arrives, and to resume after an outage). */
    runSweeps: sweeps.run,
    /** Provider side: the network confirmed or failed an agent transaction (never called by the app). */
    settleAgentTransaction: agent.settle,
  };
}
