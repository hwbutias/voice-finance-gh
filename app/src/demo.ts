/**
 * Demo data for the prototype. Balances come from the tested mock providers
 * (src/provider); activity and rules are static samples until later steps
 * (automation is step 6). Everything here is simulated.
 */

import { cedis, type Pesewas } from "../../src/money.js";
import type { AccountBalance } from "../../src/balances.js";
import { DEMO_PROVIDERS } from "../../src/provider/demo-data.js";
import { MockProvider } from "../../src/provider/mock.js";
import type { ProviderKind } from "../../src/provider/types.js";

export type DemoAccount = AccountBalance & { providerName: string; kind: ProviderKind };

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
  status: "successful" | "pending" | "failed";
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
};

export const DEMO_RULES: readonly DemoRule[] = [
  { id: "r1", name: "Wallet Balance Protection", source: "MTN MoMo", threshold: cedis(1_000), destination: "GCB Bank", active: true },
];
