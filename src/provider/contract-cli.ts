/**
 * npm run provider:contract -- <provider>
 *
 * Runs the provider contract and prints the report. Today: "demo:<providerId>" (a simulated
 * provider, e.g. demo:mtn-momo). A live sandbox (Kowri UAT) is added here once its adapter
 * exists; until every check passes, the app must not use it.
 */

import { cedis } from "../money.js";
import { contractReport, runProviderContract, type ContractDriver, type ContractFixture } from "./contract.js";
import { DEMO_PROVIDERS } from "./demo-data.js";
import { MockProvider } from "./mock.js";
import type { FinancialProviderAdapter } from "./types.js";

type Target = { name: string; adapter: FinancialProviderAdapter; fixture: ContractFixture; driver: ContractDriver };

function demo(providerId: string): Target | null {
  const providers = Object.fromEntries(DEMO_PROVIDERS.map((c) => [c.providerId, new MockProvider(c)]));
  for (const p of Object.values(providers)) p.connect(providers);
  const mock = providers[providerId];
  const config = DEMO_PROVIDERS.find((c) => c.providerId === providerId);
  if (!mock || !config) return null;
  const account = config.accounts[0]!.id;
  mock.receive(account, cedis(200));
  const destination = providerId === "telecel-cash" ? "mtn-momo" : "telecel-cash";
  return {
    name: `${config.providerName} (simulated)`,
    adapter: mock,
    fixture: {
      sourceAccountId: account,
      knownRecipientPhone: "+233558800487",
      unknownRecipientPhone: "+233599999999",
      amount: cedis(5),
      mandateDestination: { providerId: destination, accountId: DEMO_PROVIDERS.find((c) => c.providerId === destination)!.accounts[0]!.id },
    },
    driver: {
      approve: async (id) => mock.approveAuthorisation(id),
      decline: async (id) => mock.declineAuthorisation(id),
      nextOutcome: async (o) => mock.queueOutcome(o),
      settle: async (ref, o) => mock.settle(ref, o),
    },
  };
}

const arg = process.argv[2] ?? "";
const target = arg.startsWith("demo:") ? demo(arg.slice(5)) : null;
if (!target) {
  console.log(`Usage: npm run provider:contract -- demo:<provider>\nProviders: ${DEMO_PROVIDERS.map((c) => `demo:${c.providerId}`).join(", ")}\nA live sandbox (Kowri UAT) is added once its adapter exists.`);
  process.exitCode = 2;
} else {
  const results = await runProviderContract(target.adapter, target.fixture, target.driver);
  console.log(contractReport(target.name, results));
  process.exitCode = results.some((r) => r.outcome === "fail") ? 1 : 0;
}
