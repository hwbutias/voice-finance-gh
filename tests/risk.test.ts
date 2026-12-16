/** FRAUD-001: scam warnings before a payment. Warnings, never verdicts. */
import { describe, expect, it } from "vitest";
import { cedis } from "../src/money.js";
import { assessPayment, pastStatus, pauseEnds, scamPatternIn, shouldAutoPause, type PastPayment, type RiskHints } from "../src/risk.js";

const NOW = new Date("2026-12-16T12:00:00Z");
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();
const paid = (recipientId: string, amount: number, minutesAgo = 60 * 24 * 7, status: PastPayment["status"] = "successful"): PastPayment => ({
  recipientId,
  amount: cedis(amount),
  at: ago(minutesAgo),
  status,
});
const none = { scam: null, nameMismatch: false };
const assess = (recipientId: string, amount: number, history: PastPayment[] = [], hints: RiskHints = none) =>
  assessPayment({ recipientId, amount: cedis(amount), now: NOW, history, hints });

describe("assessPayment", () => {
  it("someone paid before, a usual amount: nothing to say", () => {
    expect(assess("ama", 100, [paid("ama", 100), paid("kofi", 80), paid("ama", 120)])).toEqual({ level: "none", signals: [] });
  });
  it("someone new: a gentle caution; a big first payment: high", () => {
    expect(assess("yaw", 50, [paid("ama", 100)])).toEqual({ level: "caution", signals: [{ code: "new_recipient" }] });
    expect(assess("yaw", 1_000)).toEqual({ level: "high", signals: [{ code: "large_new_recipient", amount: cedis(1_000) }] });
    // Only completed payments make someone known.
    expect(assess("yaw", 50, [paid("yaw", 50, 600, "failed"), paid("yaw", 50, 600, "not_sent")]).signals).toEqual([{ code: "new_recipient" }]);
  });
  it("far above the usual (3× the median, at least GH₵500, with 3+ payments to compare)", () => {
    const history = [paid("ama", 100), paid("ama", 150), paid("ama", 200)];
    expect(assess("ama", 600, history)).toEqual({ level: "high", signals: [{ code: "unusual_amount", amount: cedis(600), typical: cedis(150) }] });
    expect(assess("ama", 449, history).level).toBe("none");
    expect(assess("ama", 600, history.slice(0, 2)).level).toBe("none"); // too little history to say
  });
  it("several payments sent within 10 minutes (this one included); unsent ones don't count", () => {
    const history = [paid("ama", 20), paid("ama", 20, 3, "successful"), paid("ama", 20, 8, "pending")];
    expect(assess("ama", 20, history)).toEqual({ level: "high", signals: [{ code: "rapid_payments", count: 3, minutes: 10 }] });
    expect(assess("ama", 20, [paid("ama", 20), paid("ama", 20, 3, "not_sent"), paid("ama", 20, 8, "failed"), paid("ama", 20, 11)]).level).toBe("none");
  });
  it("device hints: scam words (high) and a name that differed (caution)", () => {
    expect(assess("ama", 20, [paid("ama", 20)], { scam: "refund_mistake", nameMismatch: true })).toEqual({
      level: "high",
      signals: [{ code: "scam_words", pattern: "refund_mistake" }, { code: "name_mismatch" }],
    });
  });
  it("maps lifecycle statuses", () => {
    expect(["successful", "failed", "reversed", "submitted", "unknown", "awaiting_confirmation", "cancelled"].map((s) => pastStatus(s as never))).toEqual([
      "successful", "failed", "failed", "pending", "pending", "not_sent", "not_sent",
    ]);
  });
});

describe("scam patterns in the user's words", () => {
  it.each([
    ["Send back the 200 cedis Kofi sent to me by mistake", "refund_mistake"],
    ["He said he wrongly sent it, refund him", "refund_mistake"],
    ["Pay 50 cedis to claim my prize, I won the MTN promo", "prize"],
    ["Customer care told me to send 300 cedis to this number", "impersonation"],
    ["MTN staff asked me to pay the reversal fee", "impersonation"],
    ["Send 1000 cedis for the investment, they double your money", "investment"],
    ["Pay the processing fee to release my parcel", "unlock_fee"],
    ["Ɔde sika no too me so mfomsoɔ mu, san de kɔma no", "refund_mistake"],
  ])("%s", (text, pattern) => expect(scamPatternIn(text)).toBe(pattern));
  it.each(["Send Ama 100 cedis", "Pay my ECG bill", "Send my mother 300 cedis for food", "Buy 20 cedis airtime"])("no pattern: %s", (text) =>
    expect(scamPatternIn(text)).toBeNull(),
  );
});

describe("account-takeover signs (part 2)", () => {
  const withSigns = (security: { newDeviceHours: number | null; failedSignIns: number; declines: number }) =>
    assessPayment({ recipientId: "ama", amount: cedis(20), now: NOW, history: [paid("ama", 20)], hints: none, security });
  it("a new phone is a caution; a new phone after 3 wrong codes is high; a day later, nothing", () => {
    expect(withSigns({ newDeviceHours: 2, failedSignIns: 0, declines: 0 })).toEqual({ level: "caution", signals: [{ code: "new_device", hours: 2 }] });
    expect(withSigns({ newDeviceHours: 2, failedSignIns: 3, declines: 0 })).toEqual({ level: "high", signals: [{ code: "failed_sign_ins", count: 3 }] });
    expect(withSigns({ newDeviceHours: 24, failedSignIns: 3, declines: 0 }).level).toBe("none");
    expect(withSigns({ newDeviceHours: null, failedSignIns: 5, declines: 0 }).level).toBe("none"); // the only phone ever
  });
  it("two declined approvals warn; three pause", () => {
    expect(withSigns({ newDeviceHours: null, failedSignIns: 0, declines: 1 }).level).toBe("none");
    expect(withSigns({ newDeviceHours: null, failedSignIns: 0, declines: 2 })).toEqual({ level: "high", signals: [{ code: "recent_declines", count: 2, minutes: 30 }] });
    expect([2, 3].map(shouldAutoPause)).toEqual([false, true]);
  });
  it("pause lengths", () => {
    expect(pauseEnds("1h", NOW)).toBe(new Date(NOW.getTime() + 3_600_000).toISOString());
    expect(pauseEnds("24h", NOW)).toBe(new Date(NOW.getTime() + 86_400_000).toISOString());
    expect(pauseEnds("until_resumed", NOW)).toBeNull();
  });
});
