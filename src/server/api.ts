/** The whole internal API: payments, automation and agent endpoints behind one handler. */

import type { AgentLedger, AgentNetwork } from "../agent.js";
import type { Pesewas } from "../money.js";
import { createAgentApi } from "./agent.js";
import { createAutomationApi } from "./automation.js";
import type { Handler } from "./http.js";
import { createPaymentsApi, type PaymentsDeps } from "./payments.js";

export type ApiDeps = PaymentsDeps & {
  transferFee: (providerId: string, amount: Pesewas) => Pesewas;
  reportedFloats: (agentId: string, ledger: AgentLedger) => Promise<Record<AgentNetwork, Pesewas | null>>;
};

export function createApi(deps: ApiDeps) {
  const payments = createPaymentsApi(deps);
  const automation = createAutomationApi(deps);
  const agent = createAgentApi(deps);
  const handler: Handler = (request) =>
    request.path.startsWith("/automation/") ? automation.handler(request) : request.path.startsWith("/agent/") ? agent.handler(request) : payments(request);
  return {
    handler,
    /** Provider side: money arrived in a user's account (never called by the app). */
    receiveIncoming: automation.receiveIncoming,
    /** Provider side: the network confirmed or failed an agent transaction (never called by the app). */
    settleAgentTransaction: agent.settle,
  };
}
