/**
 * npm run provider:contract -- <provider>
 *
 * Runs the provider contract and prints the report: "demo:<providerId>" (a simulated
 * provider, e.g. demo:mtn-momo) or "mtn-sandbox" (MTN's real sandbox; needs the
 * subscription keys, see docs/MTN-MOMO.md). Until every check passes, the app must not use it.
 */

import { cedis } from "../money.js";
import { contractReport, runProviderContract, type ContractDriver, type ContractFixture } from "./contract.js";
import { DEMO_PROVIDERS } from "./demo-data.js";
import { MockProvider } from "./mock.js";
import { momoConfigForDev } from "./momo-sandbox.js";
import { MtnMomoProvider } from "./mtn-momo.js";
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

/** MTN's real sandbox. The outcomes come from MTN's published test numbers. */
async function mtnSandbox(): Promise<Target | null> {
  const config = await momoConfigForDev(process.env, { log: console.log });
  if (!config) {
    console.log("MTN MoMo sandbox isn't set up: set MOMO_COLLECTION_KEY and MOMO_DISBURSEMENT_KEY (see docs/MTN-MOMO.md).");
    return null;
  }
  if (config.targetEnvironment !== "sandbox") {
    console.log("This command only runs against MTN's sandbox.");
    return null;
  }
  const momo = new MtnMomoProvider(config);
  return {
    name: "MTN MoMo sandbox (live)",
    adapter: momo,
    fixture: {
      sourceAccountId: "233244001250",
      knownRecipientPhone: "+233558800487",
      unknownRecipientPhone: "+46733123450", // MTN: AccountHolderActiveMsisdnNotFound
      amount: cedis(5),
      awaitingSourceAccountId: "46733123453", // MTN: RequestToPayPayerOngoing
      decliningSourceAccountId: "46733123451", // MTN: RequestToPayPayerRejected
      failingRecipientPhone: "+46733123450", // MTN: TransferPayeeFailed
    },
    driver: {
      // The sandbox approves on its own: wait until it has.
      approve: async (id) => {
        for (let i = 0; i < 30 && (await momo.approvalStatus(id)) === "PENDING"; i++) await new Promise((r) => setTimeout(r, 1000));
      },
    },
  };
}

const arg = process.argv[2] ?? "";
const target = arg.startsWith("demo:") ? demo(arg.slice(5)) : arg === "mtn-sandbox" ? await mtnSandbox() : null;
if (!target) {
  console.log(`Usage: npm run provider:contract -- demo:<provider> | mtn-sandbox\nSimulated: ${DEMO_PROVIDERS.map((c) => `demo:${c.providerId}`).join(", ")}`);
  process.exitCode = 2;
} else {
  const results = await runProviderContract(target.adapter, target.fixture, target.driver);
  console.log(contractReport(target.name, results));
  process.exitCode = results.some((r) => r.outcome === "fail") ? 1 : 0;
}
