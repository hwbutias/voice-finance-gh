/**
 * Reading the networks' MoMo messages by their labels. The texts below are written in the shape
 * these messages take (labels: amount, from/to, Current Balance, Transaction ID, Fee, Reference);
 * the parser is to be checked again with real messages as they arrive.
 */
import { describe, expect, it } from "vitest";
import { isSecretMessage, looksLikeMomoSms, withoutWarnings, parseMomoSms } from "../src/momo-sms.js";

describe("reading a MoMo transaction message", () => {
  it("money received: amount, who from, new balance, transaction ID", () => {
    expect(parseMomoSms("Payment received for GHS 50.00 from AMA MENSAH. Current Balance: GHS 120.50. Available Balance: GHS 120.50. Reference: Food. Transaction ID: 51234567890. TRANSACTION FEE: 0.00", "MobileMoney")).toEqual({
      network: "mtn", direction: "in", kind: "received", amountMinor: 5000, feeMinor: null, balanceMinor: 12050, counterparty: "AMA MENSAH", txnId: "51234567890", reference: "Food",
    });
  });
  it("money sent: the fee and balance are not taken for the amount", () => {
    const m = parseMomoSms("Payment made for GHS 20.00 to KOFI BOATENG. Fee charged: GHS 0.20. Current Balance: GHS 80.30. Transaction ID: 51234567891.", "MobileMoney");
    expect(m).toMatchObject({ direction: "out", kind: "payment", amountMinor: 2000, feeMinor: 20, balanceMinor: 8030, counterparty: "KOFI BOATENG", txnId: "51234567891" });
  });
  it("cash out, airtime, Telecel and AT", () => {
    expect(parseMomoSms("Cash Out of GHS 100.00 at agent JOE STORES. New balance GHS 15.00. Transaction ID 7788990011", "MobileMoney")).toMatchObject({ kind: "cash_out", direction: "out", amountMinor: 10000, balanceMinor: 1500 });
    expect(parseMomoSms("You have bought airtime of GHS 5.00. Your balance is GHS 10.00. Trans ID: AB12345", "MobileMoney")).toMatchObject({ kind: "airtime", amountMinor: 500, balanceMinor: 1000 });
    expect(parseMomoSms("Telecel Cash: You have received GHS 30.00 from 0201234567. Your new balance is GHS 45.00. Transaction ID: TC0099887", "T-CASH")).toMatchObject({ network: "telecel", direction: "in", amountMinor: 3000, balanceMinor: 4500 });
    expect(parseMomoSms("AT Money: You have sent GHS 12.00 to 0571234567. Balance: GHS 3.00. TID: AT77665544", "AT Money")).toMatchObject({ network: "at", direction: "out", amountMinor: 1200, balanceMinor: 300, txnId: "AT77665544" });
  });
  it("never reads a PIN or code message, and never guesses an unclear one", () => {
    expect(parseMomoSms("Your MoMo PIN reset code is 123456. Do not share it.", "MobileMoney")).toBeNull();
    expect(parseMomoSms("Your one-time code is 4455. GHS 10.00", "MobileMoney")).toBeNull();
    expect(parseMomoSms("Dear customer, enjoy GHS 5.00 bonus airtime this weekend!", "MTN")).toBeNull();
    expect(parseMomoSms("Hello how are you")).toBeNull();
  });
  it("a safety line ('never share your PIN') doesn't hide an ordinary transaction; a code always does", () => {
    const real = "Payment received for GHS 50.00 from AMA MENSAH. Current Balance: GHS 120.50. Transaction ID: 51234567890. Never share your PIN or OTP with anyone. MTN will never ask for your PIN.";
    expect(parseMomoSms(real, "MobileMoney")).toMatchObject({ direction: "in", amountMinor: 5000, balanceMinor: 12050 });
    expect(withoutWarnings(real)).not.toMatch(/PIN|OTP/);
    // A code inside the "don't share" sentence keeps the message secret.
    expect(isSecretMessage("Your code 482915, don't share your code with anyone.")).toBe(true);
    expect(isSecretMessage("Your OTP is 4821. Do not share this code with anyone.")).toBe(true);
    expect(isSecretMessage("Your MoMo PIN has been changed. GHS 0.00")).toBe(true);
  });
  it("knows a pasted transaction message from a request", () => {
    expect(looksLikeMomoSms("Payment received for GHS 50.00 from AMA MENSAH. Current Balance: GHS 120.50. Transaction ID: 51234567890.")).toBe(true);
    expect(looksLikeMomoSms("Send 50 cedis to Ama")).toBe(false);
  });
});

describe("the networks' own 'never share your PIN' line (cut before the secret check)", () => {
  it("a real payment message with the safety line is still read", () => {
    expect(parseMomoSms("Payment made for GHS 20.00 to KOFI BOATENG. Current Balance: GHS 80.00. Transaction ID: 51234567899. Never share your PIN or OTP with anyone.", "MobileMoney")).toMatchObject({ direction: "out", amountMinor: 2000, balanceMinor: 8000 });
  });
  it("a code is never let through, however the warning is worded", () => {
    expect(parseMomoSms("Your PIN reset code is 482913. Never share your PIN. GHS 10.00", "MobileMoney")).toBeNull();
    expect(parseMomoSms("Your OTP: 4829. Do not share this code with anyone. Payment received for GHS 10.00. Balance: GHS 20.00", "MobileMoney")).toBeNull();
    expect(parseMomoSms("Do not share code 482913 with anyone. Payment received for GHS 10.00. Balance GHS 20.00", "MobileMoney")).toBeNull();
    expect(parseMomoSms("Never share your PIN or this code: 4821. Payment received for GHS 10.00. Balance GHS 20.00", "MobileMoney")).toBeNull();
  });
});
