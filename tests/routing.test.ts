/** ROUTE-001: comparing the accounts a payment could come from. */
import { describe, expect, it } from "vitest";
import { cedis, pesewas } from "../src/money.js";
import { DEMO_PROVIDERS } from "../src/provider/demo-data.js";
import { MockProvider } from "../src/provider/mock.js";
import { cheaperRoute, compareRoutes, usableRoutes, type RouteInput } from "../src/routing.js";

const ok = (accountId: string, fee: number, extra: Partial<RouteInput> = {}): RouteInput => ({
  accountId,
  name: accountId,
  available: cedis(1_000),
  quote: { ok: true, fee: pesewas(fee), arrival: "instant" },
  isDefault: false,
  ...extra,
});
const failed = (accountId: string, error: "insufficient_funds" | "over_limit" | "provider_unavailable" | "recipient_not_found"): RouteInput => ({
  accountId,
  name: accountId,
  available: null,
  quote: { ok: false, error },
  isDefault: false,
});

describe("compareRoutes", () => {
  it("puts the lowest fee first and recommends it, with the total", () => {
    const routes = compareRoutes([ok("mtn", 300), ok("gcb", 150, { quote: { ok: true, fee: pesewas(150), arrival: "within_minutes" } }), ok("telecel", 300)], cedis(300));
    expect(routes.map((r) => r.accountId)).toEqual(["gcb", "mtn", "telecel"]);
    expect(routes[0]).toMatchObject({ recommended: true, fee: 150, total: cedis(300) + 150, arrival: "within_minutes" });
    expect(routes.filter((r) => r.recommended)).toHaveLength(1);
  });
  it("on the same fee: faster, then the default account, then the bigger balance", () => {
    const slow = ok("bank", 50, { quote: { ok: true, fee: pesewas(50), arrival: "within_minutes" } });
    expect(compareRoutes([slow, ok("a", 50)], cedis(50)).map((r) => r.accountId)).toEqual(["a", "bank"]);
    expect(compareRoutes([ok("a", 50), ok("b", 50, { isDefault: true })], cedis(50))[0]!.accountId).toBe("b");
    expect(compareRoutes([ok("a", 50, { available: cedis(10) }), ok("b", 50, { available: cedis(90) })], cedis(5))[0]!.accountId).toBe("b");
  });
  it("lists accounts that can't pay after, with why, and recommends none if none can", () => {
    const routes = compareRoutes(
      [failed("down", "provider_unavailable"), failed("poor", "insufficient_funds"), failed("cap", "over_limit"), failed("odd", "recipient_not_found"), ok("mtn", 500)],
      cedis(50),
    );
    expect(routes.map((r) => [r.accountId, r.status])).toEqual([["mtn", "ok"], ["poor", "insufficient"], ["cap", "over_limit"], ["odd", "not_possible"], ["down", "unavailable"]]);
    expect(routes.find((r) => r.accountId === "poor")).toMatchObject({ fee: null, total: null, recommended: false });
    expect(usableRoutes(routes)).toBe(1);
    expect(compareRoutes([failed("poor", "insufficient_funds")], cedis(5))[0]!.recommended).toBe(false);
  });
});

describe("cheaperRoute", () => {
  const routes = compareRoutes([ok("default", 300, { isDefault: true }), ok("gcb", 150), ok("near", 280)], cedis(300));
  it("offers the cheapest when it saves at least GH₵0.50", () => {
    expect(cheaperRoute(routes, "default")).toMatchObject({ route: { accountId: "gcb" }, saving: 150 });
  });
  it("stays quiet for small savings, the same account, or an account that can't pay", () => {
    expect(cheaperRoute(compareRoutes([ok("default", 300), ok("near", 280)], cedis(300)), "default")).toBeNull();
    expect(cheaperRoute(routes, "gcb")).toBeNull();
    expect(cheaperRoute(compareRoutes([failed("default", "insufficient_funds"), ok("gcb", 150)], cedis(300)), "default")).toBeNull();
  });
});

describe("demo providers", () => {
  const provider = (id: string) => new MockProvider(DEMO_PROVIDERS.find((p) => p.providerId === id)!);
  it("say how soon the money arrives: wallets instantly, a bank within minutes", async () => {
    const wallet = await provider("mtn-momo").quoteTransaction({ transactionId: "t1", sourceAccountId: "mtn-momo-main", amount: cedis(100), recipientPhoneE164: "+233558800487" });
    const bank = await provider("gcb-bank").quoteTransaction({ transactionId: "t2", sourceAccountId: "gcb-savings", amount: cedis(100), recipientPhoneE164: "+233558800487" });
    expect(wallet.ok && wallet.value.arrival).toBe("instant");
    expect(bank.ok && bank.value).toMatchObject({ arrival: "within_minutes", fee: cedis(1) });
  });
  it("refuse more than the per-payment limit", async () => {
    const p = new MockProvider({ ...DEMO_PROVIDERS.find((c) => c.providerId === "gcb-bank")!, accounts: [{ id: "rich", displayName: "Rich", balance: cedis(50_000) }] });
    const r = await p.quoteTransaction({ transactionId: "t3", sourceAccountId: "rich", amount: cedis(20_001), recipientPhoneE164: "+233558800487" });
    expect(r).toMatchObject({ ok: false, error: "over_limit" });
  });
});
