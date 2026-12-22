import { describe, expect, it } from "vitest";
import { billRequest, readBill } from "./read-bill";

describe("reading a bill from its words", () => {
  it("an ECG bill: biller, meter number and the amount due", () => {
    const text = "ELECTRICITY COMPANY OF GHANA\nCustomer Name: K. Mensah\nMeter No: 0123 4567 890\nPrevious balance GHS 20.00\nAmount Due: GHS 120.50\nDue date 15/01/2027";
    expect(readBill(text)).toEqual({ biller: "ECG", account: "01234567890", amountMinor: 12050 });
    expect(billRequest(readBill(text))).toBe("Pay ECG bill 120.50 cedis for meter 01234567890");
  });

  it("a Ghana Water bill with a total payable", () => {
    const text = "Ghana Water Limited\nAccount Number: 0412-334455\nTotal Amount Payable 1,245.00";
    expect(readBill(text)).toEqual({ biller: "Ghana Water", account: "0412334455", amountMinor: 124500 });
  });

  it("a DStv smartcard with one price", () => {
    expect(readBill("DStv Compact\nSmartcard Number 4123456789\nGH₵ 230.00")).toEqual({ biller: "DStv", account: "4123456789", amountMinor: 23000 });
  });

  it("never guesses between several amounts with no 'amount due'", () => {
    expect(readBill("ECG\nGHS 20.00\nGHS 35.00").amountMinor).toBeNull();
  });

  it("nothing recognisable gives no request", () => {
    expect(billRequest(readBill("Hello world"))).toBeNull();
  });
});

import { readPayment } from "./read-bill";
describe("a receipt or payment request read from a photo", () => {
  it("takes a labelled MoMo number, the total and the invoice number", () => {
    expect(readPayment("KOFI'S SHOP\nInvoice No: INV-1043\nRice 5kg GHS 60.00\nOil GHS 25.50\nTotal: GHS 85.50\nPay with MoMo: 024 123 4567")).toEqual({ to: "number", national: "0241234567", amountMinor: 8550, reference: "INV-1043" });
  });
  it("takes a MoMo Pay merchant ID", () => {
    expect(readPayment("Pay with MoMoPay\nMerchant ID: 123456\nAmount: 40.00")).toEqual({ to: "merchant", merchant: "123456", amountMinor: 4000, reference: null });
  });
  it("uses the only mobile number when none is labelled, and guesses nothing when there are several", () => {
    expect(readPayment("Ama's Hair Salon\nCall or pay 0201234567\nGHS 120")).toMatchObject({ to: "number", national: "0201234567", amountMinor: 12000 });
    expect(readPayment("Tel 0201234567 / 0541234567\nGHS 120")).toBeNull();
    expect(readPayment("Thank you for shopping")).toBeNull();
  });
});
