/**
 * Customer cash-in and cash-out with an authorised agent (PRD §16, CASH-001).
 *
 *   Cash-out: identify amount and source → verify the agent → prepare → the user
 *   approves on their provider's own prompt → the provider confirms → only then
 *   does the agent hand over the cash → receipt.
 *   Cash-in: verify the agent, the destination wallet and the amount → the user
 *   hands the cash to the agent → the agent sends it from their float (approved
 *   on the agent's own phone) → the provider confirms → receipt.
 *
 * Physical cash only ever changes hands between the customer and the agent; the
 * app never holds or moves cash. Real agent registers come from the networks
 * (no partner chosen). Every agent below is FICTIONAL: names, codes, places and
 * cash on hand are made up for the demo.
 */

import { pesewas, type Pesewas } from "./money.js";

export type CashNetwork = "mtn" | "telecel" | "at";

export type CashAgent = {
  /** The number on the agent's sign or ID card. */
  code: string;
  name: string;
  area: string;
  networks: readonly CashNetwork[];
  /** Suspended agents are refused (CASH-02). */
  authorised: boolean;
  /** Cash the agent can pay out right now (DEMO). */
  cashOnHand: Pesewas;
};

export const DEMO_CASH_AGENTS: readonly CashAgent[] = [
  { code: "482913", name: "Adom Mobile Money Centre", area: "Madina Market, Accra", networks: ["mtn", "telecel"], authorised: true, cashOnHand: pesewas(500_000) },
  { code: "517204", name: "Nana Yaa Ventures", area: "Kejetia, Kumasi", networks: ["mtn", "at"], authorised: true, cashOnHand: pesewas(300_000) },
  { code: "330918", name: "Oxford Street Telecom", area: "Osu, Accra", networks: ["telecel", "at"], authorised: true, cashOnHand: pesewas(250_000) },
  { code: "274650", name: "Blessed Hands Enterprise", area: "Kasoa", networks: ["mtn", "telecel", "at"], authorised: true, cashOnHand: pesewas(15_000) },
  { code: "902117", name: "Quick Cash Point", area: "Tema Community 1", networks: ["mtn"], authorised: false, cashOnHand: pesewas(400_000) },
];

/** Limits per cash transaction in this demo (real limits are set by each network). */
export const CASH_MIN = pesewas(100);
export const CASH_MAX = pesewas(1_000_000);

/** Which network a wallet is on. Bank accounts can't be used at a mobile money agent. */
export const NETWORK_OF_PROVIDER: Readonly<Record<string, CashNetwork>> = { "mtn-momo": "mtn", "telecel-cash": "telecel", "at-money": "at" };
export const NETWORK_NAMES: Readonly<Record<CashNetwork, string>> = { mtn: "MTN MoMo", telecel: "Telecel Cash", at: "AT Money" };

export type CashKind = "cash_out" | "cash_in";

export type CashError = "unknown_agent" | "agent_not_authorised" | "agent_wrong_network" | "agent_low_cash" | "amount_out_of_range" | "not_a_wallet";

export type CashCheck<T> = { ok: true; value: T } | { ok: false; error: CashError; message: string };

export const findAgent = (code: string) => DEMO_CASH_AGENTS.find((a) => a.code === code.replace(/\s/g, "")) ?? null;

/** Is this an authorised agent? (CASH-02) */
export function verifyAgent(code: string): CashCheck<CashAgent> {
  const agent = findAgent(code);
  if (!agent) return { ok: false, error: "unknown_agent", message: "No agent has that code. Check the number on the agent's sign." };
  if (!agent.authorised) return { ok: false, error: "agent_not_authorised", message: "This agent is not authorised right now. Please use another agent." };
  return { ok: true, value: agent };
}

/** Can this agent do this, from or to this wallet, for this amount? */
export function checkCash(input: { kind: CashKind; agentCode: string; providerId: string; amount: Pesewas }): CashCheck<{ agent: CashAgent; network: CashNetwork }> {
  const verified = verifyAgent(input.agentCode);
  if (!verified.ok) return verified;
  const agent = verified.value;
  const network = NETWORK_OF_PROVIDER[input.providerId];
  if (!network) return { ok: false, error: "not_a_wallet", message: "Agents handle mobile money wallets. Choose a wallet, not a bank account." };
  if (!agent.networks.includes(network)) {
    return { ok: false, error: "agent_wrong_network", message: `${agent.name} doesn't serve ${NETWORK_NAMES[network]}. They serve ${agent.networks.map((n) => NETWORK_NAMES[n]).join(" and ")}.` };
  }
  if (input.amount < CASH_MIN || input.amount > CASH_MAX) return { ok: false, error: "amount_out_of_range", message: "Cash amounts are from GH₵1.00 to GH₵10,000.00 here." };
  if (input.kind === "cash_out" && input.amount > agent.cashOnHand) {
    return { ok: false, error: "agent_low_cash", message: `${agent.name} doesn't have that much cash right now. Try a smaller amount or another agent.` };
  }
  return { ok: true, value: { agent, network } };
}

/** Stored as the transaction's recipient: `cash:cash_out:482913`. */
export const cashRecipientId = (kind: CashKind, agentCode: string) => `cash:${kind}:${agentCode}`;

export function parseCashRecipient(recipientId: string): { kind: CashKind; agentCode: string } | null {
  const match = /^cash:(cash_out|cash_in):(\d{6})$/.exec(recipientId);
  return match ? { kind: match[1] as CashKind, agentCode: match[2]! } : null;
}

/** The customer's own short reference to quote to the agent (CASH-06), e.g. "CO-7F3K9Q". */
export function customerReference(kind: CashKind, transactionId: string): string {
  const letters = transactionId.replace(/[^a-z0-9]/gi, "").toUpperCase().slice(-6).padStart(6, "0");
  return `${kind === "cash_out" ? "CO" : "CI"}-${letters}`;
}

/** Agents serving a network (CASH-05), authorised ones only. */
export const agentsFor = (network: CashNetwork | null) => DEMO_CASH_AGENTS.filter((a) => a.authorised && (network === null || a.networks.includes(network)));
