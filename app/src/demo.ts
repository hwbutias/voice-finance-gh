/**
 * Demo data for the prototype. Balances come from the tested mock providers
 * (src/provider); activity and rules are static samples until later steps
 * (automation is step 6). Everything here is simulated.
 */
import type { RuleStatus } from "../../src/automation.js";

import { cedis, pesewas, type Pesewas } from "../../src/money.js";
import type { DisputeParty, ProviderCallback } from "../../src/dispute.js";
import { createTransaction, transition, type Transaction, type TransactionEvent } from "../../src/lifecycle.js";
import type { AccountBalance } from "../../src/balances.js";
import { DEMO_PROVIDERS } from "../../src/provider/demo-data.js";
import { MockProvider } from "../../src/provider/mock.js";
import type { ProviderKind } from "../../src/provider/types.js";

export type DemoAccount = AccountBalance & { providerName: string; kind: ProviderKind };

/** The provider is connected but doesn't share balances (MTN's API gives only the business's balance). */
export const balanceNotShared = (a: AccountBalance) => a.status === "unavailable" && a.reason === "unsupported_capability";

/** Ask each mock provider for its balances, the same way a real adapter would be asked. */
export async function loadDemoAccounts(): Promise<DemoAccount[]> {
  const results = await Promise.all(
    DEMO_PROVIDERS.map(async (config) => {
      const provider = new MockProvider(config);
      return Promise.all(
        config.accounts.map(async (account): Promise<DemoAccount> => {
          const base = { accountId: account.id, displayName: account.displayName, providerName: config.providerName, kind: config.kind };
          const result = await provider.getBalance(account.id);
          return result.ok
            ? { ...base, status: "available", balance: result.value.available, asOf: result.value.asOf }
            : { ...base, status: "unavailable", reason: result.error };
        }),
      );
    }),
  );
  return results.flat();
}

export type ActivityItem = {
  id: string;
  kind: "sent" | "received" | "transfer" | "bill" | "airtime";
  title: string;
  subtitle: string;
  at: string;
  /** Positive = money in, negative = money out. */
  amount: Pesewas;
  /** "cancelled": stopped before any money moved, shown neutrally (not as an error). */
  status: "successful" | "pending" | "failed" | "cancelled";
};

const negative = (p: Pesewas) => (-p as Pesewas);

export const DEMO_ACTIVITY: readonly ActivityItem[] = [
  { id: "a1", kind: "sent", title: "Ama Mensah", subtitle: "MTN MoMo", at: "2026-12-15T09:12:00Z", amount: negative(cedis(100)), status: "successful" },
  { id: "a2", kind: "transfer", title: "MTN MoMo → GCB Bank", subtitle: "Settlement delayed", at: "2026-12-15T08:40:00Z", amount: negative(cedis(300)), status: "pending" },
  { id: "a3", kind: "received", title: "Kofi Asante", subtitle: "MTN MoMo", at: "2026-12-14T17:25:00Z", amount: cedis(450), status: "successful" },
  { id: "a4", kind: "bill", title: "ECG Prepaid", subtitle: "Electricity", at: "2026-12-14T12:03:00Z", amount: negative(cedis(120)), status: "successful" },
  { id: "a5", kind: "airtime", title: "Airtime", subtitle: "Telecel Cash", at: "2026-12-14T07:50:00Z", amount: negative(cedis(20)), status: "failed" },
];

export type DemoRule = {
  id: string;
  name: string;
  source: string;
  threshold: Pesewas;
  destination: string;
  active: boolean;
  /** Exact status when known (from the automation store). */
  status?: RuleStatus;
};

export const DEMO_RULES: readonly DemoRule[] = [
  { id: "r1", name: "Wallet Balance Protection", source: "MTN MoMo", threshold: cedis(1_000), destination: "GCB Bank", active: true },
];

// ---- The delayed cross-rail transfer shown in Recent activity (spec flow 3) ----

export type DemoDelayedTransfer = {
  transaction: Transaction;
  callbacks: ProviderCallback[];
  source: DisputeParty;
  destination: DisputeParty;
  route: string;
};

/**
 * Built through the real lifecycle with fixed times, so its history is genuine.
 * GH₵300 MoMo → own GCB account, debited at 08:40 but never credited.
 */
function buildDelayedTransfer(): DemoDelayedTransfer {
  const reference = "DEMO-MTN-MOMO-REF-2041";
  const steps: [string, TransactionEvent][] = [
    ["08:38:10", { type: "start_validation" }],
    ["08:38:12", { type: "recipient_verified" }],
    ["08:38:13", { type: "request_confirmation" }],
    ["08:38:40", { type: "user_confirmed" }],
    ["08:39:55", { type: "authorisation_approved", authorisationReference: "DEMO-MTN-MOMO-AUTH-2040" }],
    ["08:40:00", { type: "submitted", providerReference: reference }],
    ["08:40:05", { type: "provider_status", status: "pending", providerReference: reference }],
  ];
  let tx = createTransaction("TX-DEMO-0301", {
    amount: cedis(300),
    fee: pesewas(300),
    sourceAccountId: "mtn-momo-main",
    recipientId: "gcb-savings",
  });
  for (const [time, event] of steps) {
    const result = transition(tx, event, new Date(`2026-12-15T${time}Z`));
    if (!result.ok) throw new Error(result.message);
    tx = result.transaction;
  }
  return {
    transaction: tx,
    callbacks: [
      { receivedAt: "2026-12-15T08:40:05Z", providerReference: reference, status: "pending", channel: "submit_response" },
      { receivedAt: "2026-12-15T09:10:00Z", providerReference: reference, status: "pending", channel: "status_query" },
    ],
    source: { institutionCode: "DEMO-MTN-MOMO", institutionName: "MTN MoMo", identifier: "024 765 4321" },
    destination: { institutionCode: "DEMO-GCB", institutionName: "GCB Bank", identifier: "1021304050607" },
    route: "MTN MoMo → GCB Bank",
  };
}

export const DEMO_DELAYED = buildDelayedTransfer();
/** Which Recent activity row opens it. */
export const DEMO_DELAYED_ACTIVITY_ID = "a2";
