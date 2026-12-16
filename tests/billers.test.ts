import { describe, expect, it } from "vitest";
import { billAmount, billRecipientId, checkReference, demoToken, findBiller, lookupBill, maskReference, parseBillRecipient } from "../src/billers.js";
import { cedis } from "../src/money.js";

const ecg = findBiller("ecg-prepaid")!;

describe("references (BILL-02)", () => {
  it("meter numbers are digits of the right length", () => {
    expect(checkReference(ecg, "0123 4567 890")).toEqual({ ok: true, reference: "01234567890" });
    expect(checkReference(ecg, "12345")).toMatchObject({ ok: false, error: "invalid_reference" });
    expect(checkReference(ecg, "0123456789a")).toMatchObject({ ok: false });
  });
  it("airtime takes a Ghana phone number", () => {
    expect(checkReference(findBiller("mtn-airtime")!, "024 412 3456")).toEqual({ ok: true, reference: "+233244123456" });
  });
  it("is never shown in full", () => {
    expect(maskReference(ecg, "01234567890")).toBe("••• 7890");
    expect(maskReference(findBiller("mtn-airtime")!, "+233244123456")).toBe("024 ••• 3456");
  });
  it("round-trips as a payment recipient", () => {
    const id = billRecipientId({ billerId: "ecg-prepaid", reference: "01234567890" });
    expect(parseBillRecipient(id)).toEqual({ billerId: "ecg-prepaid", reference: "01234567890" });
    expect(parseBillRecipient("+233244123456")).toBeNull();
  });
});

describe("lookup (BILL-03)", () => {
  it("returns the name on record and the amount due", () => {
    expect(lookupBill("ghana-water", "2001234567")).toEqual({
      ok: true,
      value: { billerId: "ghana-water", reference: "2001234567", referenceMasked: "••• 4567", customerName: "Akua Asantewaa", outstanding: 6_720 },
    });
    expect(lookupBill("ecg-prepaid", "01234567890")).toMatchObject({ ok: true, value: { outstanding: null } });
  });
  it("refuses unknown accounts and airtime on the wrong network", () => {
    expect(lookupBill("dstv", "1111111111")).toMatchObject({ ok: false, error: "account_not_found" });
    expect(lookupBill("telecel-airtime", "0244123456")).toMatchObject({ ok: false, error: "wrong_network" });
    expect(lookupBill("nope", "1")).toMatchObject({ ok: false, error: "unknown_biller" });
  });
});

describe("amounts", () => {
  it("bundles cost their price; other amounts must be within limits", () => {
    expect(billAmount(findBiller("mtn-data")!, { bundleId: "mtn-5gb" })).toMatchObject({ ok: true, amount: cedis(40) });
    expect(billAmount(findBiller("mtn-data")!, { amount: cedis(40) })).toMatchObject({ ok: false, error: "unknown_bundle" });
    expect(billAmount(ecg, { amount: cedis(50) })).toMatchObject({ ok: true, amount: cedis(50) });
    expect(billAmount(ecg, { amount: cedis(1) })).toMatchObject({ ok: false, error: "amount_out_of_range" });
  });
});

it("demo tokens are 20 digits in groups of 4, stable per payment", () => {
  expect(demoToken("tx_1")).toMatch(/^\d{4}( \d{4}){4}$/);
  expect(demoToken("tx_1")).toBe(demoToken("tx_1"));
  expect(demoToken("tx_1")).not.toBe(demoToken("tx_2"));
});

it("matches what people call a biller", async () => {
  const { billersMatching } = await import("../src/billers.js");
  expect(billersMatching("internet").map((b) => b.id)).toEqual(["surfline"]);
  expect(billersMatching("light").map((b) => b.id)).toEqual(["ecg-prepaid", "ecg-postpaid"]);
  expect(billersMatching("ECG prepaid").map((b) => b.id)).toEqual(["ecg-prepaid"]);
  expect(billersMatching("Ghana Water").map((b) => b.id)).toEqual(["ghana-water"]);
  expect(billersMatching("school fees")).toEqual([]);
});
