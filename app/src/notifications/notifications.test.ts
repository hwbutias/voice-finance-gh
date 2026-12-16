import { describe, expect, it } from "vitest";
import { pesewas } from "../../../src/money";
import { AutomationStore } from "../automation/store";
import { deviceAlerter } from "./device";
import { feedFromAutomation, noticeFromLog } from "./feed";
import { LocalNotifications, type Notice } from "./store";
import { noticeText } from "./text";

const notice = (over: Partial<Notice>): Notice => ({ id: "n1", kind: "payment_succeeded", data: { amount_minor: 2000, counterparty: "Ama Mensah", account_name: "Telecel Cash" }, createdAt: "2026-12-16T10:00:00Z", read: false, ...over });

describe("noticeText", () => {
  it("words each kind, in English and Twi", () => {
    expect(noticeText(notice({}), true)).toEqual({ title: "Payment successful", body: "GH₵20.00 sent to Ama Mensah from Telecel Cash." });
    expect(noticeText(notice({}), false).title).toBe("Sika no akɔ");
    expect(noticeText(notice({ kind: "payment_delayed", data: { amount_minor: 2000, counterparty: "Kofi", reference: "REF-1" } }), true).body).toBe(
      "GH₵20.00 to Kofi hasn't been confirmed yet. We're tracking it under reference REF-1. Don't pay again.",
    );
    expect(noticeText(notice({ kind: "rule_skipped", data: { rule_name: "Savings", reason: "daily_limit_reached" } }), true)).toEqual({ title: "Rule skipped: Savings", body: "Nothing moved this time because it reached its daily limit." });
    expect(noticeText(notice({ kind: "money_received", data: { amount_minor: 20_000, counterparty: "Adom", account_name: "MTN MoMo", cash: "cash_in" } }), true).title).toBe("Deposit received");
  });
  it("hides amounts when asked (lock screens, hidden balances)", () => {
    const text = noticeText(notice({}), true, true);
    expect(text.body).toBe("Money sent to Ama Mensah from Telecel Cash.");
    expect(text.body).not.toContain("GH₵");
  });
});

describe("LocalNotifications", () => {
  it("starts with labelled demo notices, adds new ones first, and marks read", async () => {
    const store = new LocalNotifications(() => new Date("2026-12-16T10:00:00Z"));
    expect(store.getState().items.every((n) => n.demo)).toBe(true);
    expect(store.getState().unread).toBe(2);
    store.push("money_received", { amount_minor: 100 });
    expect(store.getState().items[0]).toMatchObject({ kind: "money_received", read: false });
    expect(store.getState().unread).toBe(3);
    await store.markRead(store.getState().items[0]!.id);
    expect(store.getState().unread).toBe(2);
    await store.markAllRead();
    expect(store.getState().unread).toBe(0);
  });
});

describe("demo automation feed", () => {
  it("money arriving and a rule's transfer become notifications", async () => {
    const automation = new AutomationStore();
    const notices = new LocalNotifications();
    feedFromAutomation(automation, notices);
    const id = await automation.saveDraft({ name: "Wallet Balance Protection", sourceAccountId: "mtn-momo-main", destinationAccountId: "gcb-savings", maxBalance: pesewas(100_000), dailyLimit: pesewas(500_000) });
    await automation.activate(id!);
    await automation.receive("mtn-momo-main", pesewas(400_000));
    const kinds = notices.getState().items.filter((n) => !n.demo).map((n) => n.kind);
    expect(kinds).toEqual(["rule_moved", "money_received"]);
    expect(noticeFromLog({ kind: "activated", at: "", ruleName: "x" })).toBeNull();
  });
});

describe("device alerts", () => {
  it("alert only for new unread notices, only when on, never for what was there at start", () => {
    const shown: string[] = [];
    const alert = deviceAlerter((title, body) => shown.push(`${title}: ${body}`));
    const first = notice({ id: "a" });
    expect(alert([first], true, false, true)).toBe(0);
    expect(alert([notice({ id: "b" }), first], true, true, true)).toBe(1);
    expect(shown).toEqual(["Payment successful: Money sent to Ama Mensah from Telecel Cash."]);
    expect(alert([notice({ id: "c" })], true, false, false)).toBe(0);
    expect(alert([notice({ id: "c" })], true, false, true)).toBe(0); // already seen
  });
});
