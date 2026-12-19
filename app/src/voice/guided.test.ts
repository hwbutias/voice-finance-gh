import { describe, expect, it } from "vitest";
import { pesewas } from "../../../src/money.js";
import { emptyIntent } from "../../../src/rails/catalog.js";
import { shortcutLink } from "../../../src/rails/adapters/guided-handoff.js";
import { checklistFor, shortcutRequest } from "./guided";

const param = (intent: Parameters<typeof shortcutLink>[1]) => new URL(shortcutLink("https://example.test/", intent)).searchParams.get("intent");
const sendIntent = (over: object = {}) => ({
  ...emptyIntent("SEND_MOMO"),
  recipient: { ...emptyIntent("SEND_MOMO").recipient, phone: "0558800487" },
  amountGhs: 20,
  reference: "food",
  ...over,
});

describe("MTN's steps from the catalog, with the person's details", () => {
  it("a send: the menu by its words, the number twice, amount, reference, then the PIN on MTN's screen", () => {
    const items = checklistFor({ code: "*170#", purpose: "send", send: { amount: pesewas(550), national: "0558800487", reference: "Transport" } });
    expect(items).toEqual([
      { kind: "choose", option: "Transfer Money" },
      { kind: "choose", option: "MoMo User" },
      { kind: "enter_phone", phone: "0558800487", again: false },
      { kind: "enter_phone", phone: "0558800487", again: true },
      { kind: "enter_amount", amount: "5.50" },
      { kind: "enter_reference", reference: "Transport" },
      { kind: "pin_on_network_screen" },
      { kind: "wait_for_confirmation" },
    ]);
  });

  it("no note: MTN still asks for a reference, so 'Payment'", () => {
    const items = checklistFor({ code: "*170#", purpose: "send", send: { amount: pesewas(500), national: "0558800487", reference: null } });
    expect(items).toContainEqual({ kind: "enter_reference", reference: "Payment" });
  });

  it("a balance check: My Wallet, Check Balance, PIN", () => {
    expect(checklistFor({ code: "*170#", purpose: "balance", send: null }).map((i) => i.kind)).toEqual(["choose", "choose", "pin_on_network_screen", "wait_for_confirmation"]);
  });

  it("menus without confirmed steps: none (the person follows MTN's menu)", () => {
    expect(checklistFor({ code: "*124#", purpose: "airtime_balance", send: null })).toEqual([]);
  });
});

describe("Siri Shortcut links", () => {
  it("become a typed request the assistant understands", () => {
    expect(shortcutRequest(param(sendIntent()))).toBe("Send 20 cedis to 0558800487 for food");
    expect(shortcutRequest(param(sendIntent({ reference: null, amountGhs: 5.5 })))).toBe("Send 5.50 cedis to 0558800487");
    expect(shortcutRequest(param(emptyIntent("CHECK_BALANCE")))).toBe("What's my MoMo balance?");
  });

  it("anything incomplete, secret-looking or unknown is dropped", () => {
    expect(shortcutRequest(param(sendIntent({ amountGhs: null })))).toBeNull();
    expect(shortcutRequest(param(sendIntent({ reference: "pin 1234" })))).toBeNull();
    expect(shortcutRequest(param(sendIntent({ recipient: { ...emptyIntent("SEND_MOMO").recipient, phone: "12345" } })))).toBeNull();
    expect(shortcutRequest(param(emptyIntent("ALLOW_CASH_OUT")))).toBeNull();
    expect(shortcutRequest("garbage")).toBeNull();
    expect(shortcutRequest(null)).toBeNull();
  });
});
