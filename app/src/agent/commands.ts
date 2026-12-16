/**
 * Answers agent commands (PRD §19.1) from the agent's own records. Nothing
 * moves money here: cash-in and cash-out only open the form, filled in, for
 * the agent to check and record. Discreet mode: answers are text only, never
 * spoken, and customer numbers are masked.
 */

import { AGENT_NETWORKS, availableFloat, NETWORK_NAMES, summarize, type AgentNetwork } from "../../../src/agent.js";
import type { AgentCommand } from "../../../src/agent-commands.js";
import { add, formatCedis, ZERO, type Pesewas } from "../../../src/money.js";
import { maskPhone, normalizeGhanaPhone } from "../../../src/phone.js";
import type { Strings } from "../i18n";
import { sayMoney } from "../voice/voice-out";
import type { AgentBackend } from "./store";

export type CashPrefill = { direction: "cash_in" | "cash_out"; network: AgentNetwork | null; phone: string | null; amount: Pesewas | null; networkGuessed: boolean };

export type AgentReply = {
  /** Shown on screen. */
  text: string;
  /** Read aloud, or null (discreet mode, or nothing worth saying). Never holds a customer's number. */
  speak: string | null;
  action: { kind: "cash"; prefill: CashPrefill } | { kind: "reconcile" } | null;
};

export async function answerAgentCommand(command: AgentCommand, store: AgentBackend, t: Strings, options: { discreet: boolean; now: Date }): Promise<AgentReply> {
  const a = t.agent.ask;
  const { ledger } = store.getState();
  const reply = (text: string, action: AgentReply["action"] = null, spoken: string | null = text): AgentReply => ({
    text,
    speak: options.discreet || spoken === null ? null : sayMoney(spoken),
    action,
  });

  switch (command.kind) {
    case "float": {
      if (command.network) return reply(a.float(NETWORK_NAMES[command.network], formatCedis(availableFloat(ledger, command.network))));
      const lines = AGENT_NETWORKS.map((n) => ({ name: NETWORK_NAMES[n], amount: availableFloat(ledger, n) }));
      const total = lines.reduce((sum, l) => add(sum, l.amount), ZERO);
      return reply(a.floatAll(lines.map((l) => `${l.name} ${formatCedis(l.amount)}`).join(", "), formatCedis(total)));
    }
    case "earnings": {
      const today = summarize(ledger, "all", options.now);
      return reply(a.earnings(formatCedis(today.commissions), today.count));
    }
    case "reconcile":
      return reply(a.reconcile, { kind: "reconcile" });
    case "cash": {
      const phone = command.phone ? normalizeGhanaPhone(command.phone) : null;
      const who = phone?.ok ? (options.discreet ? maskPhone(phone.phone) : phone.phone.national) : null;
      const what = command.direction === "cash_in" ? a.deposit : a.withdrawal;
      const amount = command.amount === null ? null : formatCedis(command.amount);
      const network = command.network ? NETWORK_NAMES[command.network] : null;
      const text = a.cashReady(what, amount, who, network, command.networkGuessed);
      // Spoken without the customer's number.
      return reply(text, { kind: "cash", prefill: { ...command } }, a.cashReady(what, amount, null, network, false));
    }
    case "alert": {
      if (!command.network || command.threshold === null) return reply(a.alertMissing);
      const ok = await store.setFloatAlert(command.network, command.threshold);
      return ok ? reply(a.alertSet(NETWORK_NAMES[command.network], formatCedis(command.threshold))) : reply(store.getState().error ?? a.failed);
    }
    case "unknown":
      return reply(a.help, null, null);
  }
}
