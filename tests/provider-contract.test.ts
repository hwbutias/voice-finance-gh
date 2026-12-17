/** The provider contract, run against every simulated provider, and shown to catch broken ones. */
import { describe, expect, it } from "vitest";
import { cedis, pesewas } from "../src/money.js";
import { contractReport, runProviderContract, type ContractDriver, type ContractFixture } from "../src/provider/contract.js";
import { DEMO_PROVIDERS } from "../src/provider/demo-data.js";
import { MockProvider } from "../src/provider/mock.js";
import type { FinancialProviderAdapter } from "../src/provider/types.js";

function demoNetwork() {
  const providers = Object.fromEntries(DEMO_PROVIDERS.map((c) => [c.providerId, new MockProvider(c)]));
  for (const p of Object.values(providers)) p.connect(providers);
  return providers;
}
const mainAccount = (providerId: string) => DEMO_PROVIDERS.find((c) => c.providerId === providerId)!.accounts[0]!.id;
const driverFor = (mock: MockProvider): ContractDriver => ({
  approve: async (id) => mock.approveAuthorisation(id),
  decline: async (id) => mock.declineAuthorisation(id),
  nextOutcome: async (o) => mock.queueOutcome(o),
  settle: async (ref, o) => mock.settle(ref, o),
  timeoutMs: 2_000,
});
const fixtureFor = (providerId: string): ContractFixture => ({
  sourceAccountId: mainAccount(providerId),
  knownRecipientPhone: "+233558800487",
  unknownRecipientPhone: "+233599999999",
  amount: cedis(5),
  mandateDestination: { providerId: "telecel-cash", accountId: mainAccount("telecel-cash") },
});
const outcomes = (results: Awaited<ReturnType<typeof runProviderContract>>) => Object.fromEntries(results.map((r) => [r.id, r.outcome]));

describe("every simulated provider meets the contract", () => {
  for (const config of DEMO_PROVIDERS) {
    it(config.providerName, async () => {
      const providers = demoNetwork();
      const mock = providers[config.providerId]!;
      mock.receive(mainAccount(config.providerId), cedis(200)); // sandbox money (AT Money starts empty)
      const fixture = { ...fixtureFor(config.providerId), ...(config.providerId === "telecel-cash" ? { mandateDestination: { providerId: "mtn-momo", accountId: mainAccount("mtn-momo") } } : {}) };
      const results = await runProviderContract(mock, fixture, driverFor(mock));
      expect(results.filter((r) => r.outcome === "fail"), contractReport(config.providerName, results)).toEqual([]);
      // With every sandbox control available, only mandates may be skipped (not every provider offers them).
      expect(results.filter((r) => r.outcome === "skip")).toEqual([]);
      if (config.capabilities?.includes("mandates")) expect(results.find((r) => r.id === "C15")!.outcome).toBe("pass");
    });
  }

  it("without sandbox controls, the checks that need them are skipped with a reason, never passed", async () => {
    const mock = demoNetwork()["telecel-cash"]!;
    const results = await runProviderContract(mock, fixtureFor("telecel-cash"));
    const skipped = results.filter((r) => r.outcome === "skip");
    expect(skipped.map((r) => r.id)).toEqual(["C09", "C10", "C11", "C12", "C13", "C14"]);
    expect(results.find((r) => r.id === "C15")!.outcome).toBe("not_offered"); // Telecel has no standing approvals
    expect(skipped.every((r) => r.detail.length > 10)).toBe(true);
    expect(results.filter((r) => r.outcome === "fail")).toEqual([]);
    expect(contractReport("Telecel Cash (no controls)", results)).toMatch(/6 skipped, 1 not offered\. Skipped checks must pass before going live\./);
  });
});

/** A provider with one thing wrong, built on the simulated one. */
function broken(change: (mock: MockProvider, adapter: FinancialProviderAdapter) => void) {
  const mock = demoNetwork()["telecel-cash"]!;
  const adapter = Object.create(mock) as FinancialProviderAdapter;
  change(mock, adapter);
  return { adapter, mock };
}

describe("the contract catches a provider that gets something wrong", () => {
  const failsOn = async (id: string, change: Parameters<typeof broken>[0]) => {
    const { adapter, mock } = broken(change);
    const results = await runProviderContract(adapter, fixtureFor("telecel-cash"), driverFor(mock));
    const hit = results.find((r) => r.id === id)!;
    expect(hit.outcome, contractReport("broken", results)).toBe("fail");
    return { hit, results };
  };

  it("debits twice when a payment is sent again", async () => {
    let n = 0;
    const { hit } = await failsOn("C10", (mock, a) => {
      a.submitTransaction = async (id, auth) => {
        const r = await mock.submitTransaction(id, auth);
        return r.ok ? { ...r, value: { ...r.value, providerReference: `${r.value.providerReference}-${++n}` } } : r;
      };
    });
    expect(hit.detail).toMatch(/new reference/);
  });

  it("sends twice when three sends arrive at once", async () => {
    let n = 0;
    await failsOn("C11", (mock, a) => {
      a.submitTransaction = async (id, auth) => {
        const r = await mock.submitTransaction(id, auth);
        return r.ok ? { ...r, value: { ...r.value, providerReference: `R${++n}` } } : r;
      };
    });
  });

  it("invents a name for a number that isn't registered", async () => {
    const { hit } = await failsOn("C04", (_m, a) => {
      a.verifyRecipient = async (req) => ({ ok: true, value: { registeredName: "Customer", network: "MTN", phoneE164: req.phoneE164 } });
    });
    expect(hit.detail).toMatch(/returned a name \("Customer"\)/);
  });

  it("quotes a total that doesn't add up", async () => {
    await failsOn("C06", (mock, a) => {
      a.quoteTransaction = async (req) => {
        const r = await mock.quoteTransaction(req);
        return r.ok ? { ...r, value: { ...r.value, total: pesewas(r.value.total + 1) } } : r;
      };
    });
  });

  it("asks the user to type their PIN into the app", async () => {
    const { hit } = await failsOn("C07", (mock, a) => {
      a.initiateAuthorisation = async (req) => {
        const r = await mock.initiateAuthorisation(req);
        return r.ok ? { ...r, value: { ...r.value, instructions: "Please enter your MoMo PIN in the app to approve." } } : r;
      };
    });
    expect(hit.detail).toMatch(/ask for a secret/);
  });

  it("sends before the user approves", async () => {
    await failsOn("C08", (mock, a) => {
      a.submitTransaction = async (id, auth) => {
        mock.approveAuthorisation(auth);
        return mock.submitTransaction(id, auth);
      };
    });
  });

  it("debits for a declined or failed payment", async () => {
    await failsOn("C14", (mock, a) => {
      a.submitTransaction = async (id, auth) => {
        const r = await mock.submitTransaction(id, auth);
        if (r.ok && r.value.status === "failed") mock.receive(mainAccount("telecel-cash"), pesewas(-cedis(5)));
        return r;
      };
    });
  });

  it("changes a delayed payment's reference", async () => {
    await failsOn("C13", (mock, a) => {
      a.getTransactionStatus = async (ref) => {
        const r = await mock.getTransactionStatus(ref);
        return r.ok && r.value.status === "successful" ? { ...r, value: { ...r.value, providerReference: `${ref}-NEW` } } : r;
      };
    });
  });

  it("crashes, or never answers, instead of returning an error", async () => {
    const { results } = await failsOn("C02", (_m, a) => {
      a.getTransactionStatus = async () => {
        throw new Error("socket hang up");
      };
    });
    expect(results.find((r) => r.id === "C02")!.detail).toMatch(/threw instead of answering: socket hang up/);
    const slow = broken((_m, a) => {
      a.verifyRecipient = () => new Promise(() => {});
    });
    const timed = await runProviderContract(slow.adapter, fixtureFor("telecel-cash"), { ...driverFor(slow.mock), timeoutMs: 50 });
    expect(timed.find((r) => r.id === "C03")).toMatchObject({ outcome: "fail", detail: expect.stringMatching(/took longer than/) });
  });

  it("can't check a recipient's registered name (the app needs it before every payment)", async () => {
    const { hit } = await failsOn("C01", (mock, a) => {
      a.getCapabilities = async () => {
        const c = await mock.getCapabilities();
        return { ...c, capabilities: c.capabilities.filter((x) => x !== "verify_recipient") };
      };
    });
    expect(hit.detail).toMatch(/needs verify_recipient/);
  });

  it("answers with an error the app doesn't know", async () => {
    await failsOn("C02", (_m, a) => {
      a.getTransactionStatus = async () => ({ ok: false, error: "E_404" as never, message: "nope" });
    });
  });
});
