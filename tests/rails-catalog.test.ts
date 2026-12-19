import { describe, expect, it } from "vitest";
import { CATALOG_SYSTEM_INSTRUCTION, CATALOG_TOOLS, handleCatalogTool } from "../src/rails/ai-tool.js";
import {
  BANKS_CATALOG,
  USSD_CATALOG,
  applySlotEdit,
  catalogProblems,
  emptyIntent,
  flowsFor,
  intentProblems,
  networkHint,
  telUrl,
} from "../src/rails/catalog.js";
import { evaluateRule } from "../src/rails/rules.js";
import type { PaymentIntent, PendingRuleIntent, UssdCatalog } from "../src/rails/types.js";

describe("the Ghana USSD catalog", () => {
  it("loads clean", () => {
    expect(catalogProblems(USSD_CATALOG, BANKS_CATALOG)).toEqual([]);
  });

  it("holds the 23 banks of the brief plus GhanaPay", () => {
    expect(BANKS_CATALOG.banks).toHaveLength(24);
    expect(BANKS_CATALOG.banks.find((b) => b.bankCode === "rep")?.ussdCode).toBe("*414#");
  });

  it("marks everything as not yet checked on a real line", () => {
    expect(USSD_CATALOG.flows.every((f) => f.needsLiveVerify)).toBe(true);
    expect(BANKS_CATALOG.banks.every((b) => b.needsLiveVerify)).toBe(true);
  });

  it("records how every entry was checked, with sources for the confirmed ones", () => {
    for (const e of [...USSD_CATALOG.flows, ...USSD_CATALOG.standaloneCodes, ...BANKS_CATALOG.banks]) {
      expect(e.verification.checkedOn).toBe("2026-12-19");
      if (e.verification.status === "official" || e.verification.status === "press") expect(e.verification.sources.length).toBeGreaterThan(0);
    }
  });

  it("blocks identity registration codes (Ghana Card and SIM)", () => {
    expect(USSD_CATALOG.standaloneCodes.filter((c) => c.code === "*404#").every((c) => c.blocked)).toBe(true);
  });

  it("blocks a code that would carry the PIN", () => {
    expect(USSD_CATALOG.standaloneCodes.find((c) => c.code === "*134*PIN#")?.blocked).toBeDefined();
  });

  it("rejects a money flow that doesn't stop for the PIN", () => {
    const bad: UssdCatalog = {
      ...USSD_CATALOG,
      flows: [{ ...USSD_CATALOG.flows[0]!, flowId: "BAD", recoveryFlowId: null, steps: [{ type: "INPUT_AMOUNT" }, { type: "READ_RESULT" }] }],
    };
    expect(catalogProblems(bad, BANKS_CATALOG)).toContain("BAD: a money flow without a PIN hand-off");
  });

  it("rejects steps after the hand-off (nothing is typed once the PIN screen is up)", () => {
    const bad: UssdCatalog = {
      ...USSD_CATALOG,
      flows: [{ ...USSD_CATALOG.flows[0]!, flowId: "BAD", recoveryFlowId: null, steps: [{ type: "INPUT_AMOUNT" }, { type: "PIN_HANDOFF" }, { type: "INPUT_REF" }] }],
    };
    expect(catalogProblems(bad, BANKS_CATALOG)).toContain("BAD: steps after the hand-off");
  });

  it("chooses menu options by words, with a way to page", () => {
    const send = USSD_CATALOG.flows.find((f) => f.flowId === "MTN_SEND_MOMO")!;
    const first = send.steps[0]!;
    expect(first.labels?.some((p) => new RegExp(p, "i").test("Transfer Money"))).toBe(true);
    expect(first.moreLabels?.length).toBeGreaterThan(0);
  });

  it("never returns blocked flows from a lookup", () => {
    expect(USSD_CATALOG.flows.filter((f) => f.blocked).length).toBeGreaterThan(0);
    for (const f of flowsFor("CHECK_BALANCE")) expect(f.blocked).toBeUndefined();
  });

  it("encodes # in tel: links", () => {
    expect(telUrl("*170#")).toBe("tel:*170%23");
    expect(telUrl("*713*414#")).toBe("tel:*713*414%23");
    expect(() => telUrl("*134*1234#; rm")).toThrow();
  });
});

describe("PaymentIntent", () => {
  const send = (): PaymentIntent => ({ ...emptyIntent("SEND_MOMO", "tw"), recipient: { ...emptyIntent("SEND_MOMO").recipient, query: "Ama", phone: "0244001250", name: "Ama" }, amountGhs: 50 });

  it("a complete send has no problems; the intent stays English whatever was spoken", () => {
    expect(intentProblems(send())).toEqual([]);
    expect(send().type).toBe("SEND_MOMO");
  });

  it("'make it 2 cedis' changes only the amount", () => {
    const edited = applySlotEdit(send(), { field: "amountGhs", value: 2 });
    expect(edited).toEqual({ ...send(), amountGhs: 2 });
  });

  it("a new number clears the confirmed network", () => {
    const confirmed = applySlotEdit(send(), { field: "networkOverride", value: "MTN" });
    expect(confirmed.networkSource).toBe("user");
    const moved = applySlotEdit(confirmed, { field: "recipient.phone", value: "+233 20 123 4567" });
    expect(moved).toMatchObject({ networkOverride: null, networkSource: null, recipient: { phone: "0201234567" } });
  });

  it("the prefix is only a hint and can't lock the network", () => {
    expect(networkHint("0244001250")).toBe("MTN");
    expect(intentProblems({ ...send(), networkOverride: "MTN", networkSource: "prefix_hint" })).toContain("network can't be locked from a prefix: confirm it with the person");
  });

  it("allowing a cash-out needs the extra confirmation", () => {
    expect(intentProblems(emptyIntent("ALLOW_CASH_OUT"))).toContain("allowing a cash-out needs a second confirmation");
    expect(intentProblems({ ...emptyIntent("ALLOW_CASH_OUT"), extraConfirmation: true })).toEqual([]);
  });

  it("refuses a reference that looks like a PIN or code, and bad meter numbers", () => {
    expect(intentProblems({ ...send(), reference: "my pin 1234" })).toContain("reference too long or looks like a secret");
    expect(intentProblems({ ...emptyIntent("PAY_BILL_ECG"), amountGhs: 20, recipient: { ...emptyIntent("PAY_BILL_ECG").recipient, meterId: "123" } })).toContain(
      "ECG meter number must be 11 to 13 digits",
    );
  });
});

describe("the AI lookup tools", () => {
  it("offers lookups and an intent tool, and tells the model never to invent codes or ask for a PIN", () => {
    expect(CATALOG_TOOLS.map((t) => t.name)).toEqual(["lookup_ussd_flow", "list_banks", "list_standalone_codes", "propose_payment_intent"]);
    expect(CATALOG_SYSTEM_INSTRUCTION).toMatch(/from memory/);
    expect(CATALOG_SYSTEM_INSTRUCTION).toMatch(/PIN/);
  });

  it("answers a lookup from the catalog", () => {
    const r = handleCatalogTool("lookup_ussd_flow", { intentType: "SEND_MOMO", carrier: "MTN" });
    expect(r.ok).toBe(true);
    expect(JSON.stringify(r)).toContain("*170#");
  });

  it("says plainly when there's nothing", () => {
    expect(handleCatalogTool("lookup_ussd_flow", { intentType: "SIM_CHECK" })).toEqual({
      ok: true,
      data: [expect.objectContaining({ flowId: "SIM_CHECK", ussdCode: null })],
    });
    expect(handleCatalogTool("lookup_ussd_flow", { intentType: "MADE_UP" }).ok).toBe(false);
  });

  it("never offers a code the check couldn't confirm", () => {
    const banks = handleCatalogTool("list_banks", {});
    expect(JSON.stringify(banks)).not.toContain("*977#");
    expect(JSON.stringify(banks)).toContain("*966#");
    // NIB corrected from the brief's *804# to its own site's *710#.
    expect(JSON.stringify(banks)).toContain("*710#");
    expect(JSON.stringify(banks)).not.toContain("*804#");
    expect(JSON.stringify(handleCatalogTool("lookup_ussd_flow", { intentType: "SEND_MOMO" }))).not.toContain("*270#");
  });

  it("never lists the blocked PIN code", () => {
    expect(JSON.stringify(handleCatalogTool("list_standalone_codes", { carrier: "TELECEL" }))).not.toContain("PIN");
  });
});

describe("PendingRuleIntent", () => {
  const rule: PendingRuleIntent = {
    ruleId: "r1",
    when: { balanceOf: { kind: "wallet", carrier: "MTN" }, belowGhs: 100 },
    then: { intent: { ...emptyIntent("SEND_MOMO"), amountGhs: 50 }, notify: ["push"] },
    cooldownHours: 24,
    lastFiredIso: null,
  };

  it("below the threshold: a reminder that opens the confirmation card, never a payment", () => {
    expect(evaluateRule(rule, 80, "2026-12-19T10:00:00Z")).toMatchObject({ action: "OPEN_CONFIRMATION_CARD", notify: ["push"] });
  });

  it("not below, unknown balance or within the cooldown: nothing", () => {
    expect(evaluateRule(rule, 150, "2026-12-19T10:00:00Z")).toBeNull();
    expect(evaluateRule(rule, null, "2026-12-19T10:00:00Z")).toBeNull();
    expect(evaluateRule({ ...rule, lastFiredIso: "2026-12-19T00:00:00Z" }, 80, "2026-12-19T10:00:00Z")).toBeNull();
  });
});
