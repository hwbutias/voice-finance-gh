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
