import { describe, expect, it } from "vitest";
import { routeBank } from "../src/rails/bank-router.js";
import { buildBankDisputeDossier, lockForReconcile, mayRetry, redactUssdSnippet } from "../src/rails/reconcile.js";
import type { BankApiCapabilities, BankPaymentIntent, BankRouteInput, BankTxn, OpenBankingConsent } from "../src/rails/types.js";

const psp: BankApiCapabilities = { momoCollection: true, gipPayout: true, accountNameEnquiry: true, minGhs: 1, maxGhs: 100_000 };
const intent = (over: Partial<BankPaymentIntent> = {}): BankPaymentIntent => ({
  direction: "MOMO_TO_BANK",
  bankCode: "gcb",
  accountNumber: "1234567890123",
  walletPhone: "0244001250",
  walletCarrier: "MTN",
  amountGhs: 50,
  reference: "rent",
  spokenLanguage: "en",
  ...over,
});
const route = (over: Partial<BankRouteInput> = {}) => routeBank({ platform: "android", isOnline: true, intent: intent(), api: psp, ...over });

describe("BankExecutionRouter", () => {
  it("MOMO_TO_BANK online with a licensed partner: GIP rail, on every platform", () => {
    for (const platform of ["android", "ios", "web"] as const) expect(route({ platform }).rail).toBe("LICENSED_API_GIP_RAIL");
  });

  it("BANK_TO_MOMO never goes to the API: no API can debit a person's own bank account", () => {
    for (const platform of ["android", "ios", "web"] as const) {
      expect(route({ platform, intent: intent({ direction: "BANK_TO_MOMO" }) }).rail).toBe("BANK_USSD_RAIL");
    }
  });

  it("offline, either direction: the bank's USSD (Android opens it, iOS and web get a tel: link)", () => {
    for (const direction of ["BANK_TO_MOMO", "MOMO_TO_BANK", "BANK_TO_BANK_GIP", "BALANCE"] as const) {
      expect(route({ isOnline: false, intent: intent({ direction }) })).toMatchObject({ rail: "BANK_USSD_RAIL", mode: "open_only", telUrl: "tel:*422%23" });
      expect(route({ platform: "ios", isOnline: false, intent: intent({ direction }) }).rail).toBe("BANK_USSD_RAIL");
    }
  });

  it("no GIP payout without an account-name check", () => {
    expect(route({ api: { ...psp, accountNameEnquiry: false } }).rail).toBe("BANK_USSD_RAIL");
  });

  it("outside the partner's limits: not the API", () => {
    expect(route({ intent: intent({ amountGhs: 0.5 }) }).rail).toBe("BANK_USSD_RAIL");
    expect(route({ intent: intent({ amountGhs: 100_000.01 }) }).rail).toBe("BANK_USSD_RAIL");
  });

  it("the person asks for their bank's app: details to copy, no automation inside the app", () => {
    const r = route({ prefersApp: true, intent: intent({ direction: "BANK_TO_BANK_GIP" }) });
    expect(r.rail).toBe("BANK_APP_ASSIST_RAIL");
    expect(r.appAssist?.copySteps.map((s) => s.label)).toEqual(["Account number", "Mobile money number", "Amount (GH₵)", "Reference"]);
    // No verified app links yet: the person opens the app themselves.
    expect(r.appAssist?.androidPackages).toEqual([]);
  });

  it("Approvals (Absa's My Approvals): USSD only, and only where listed", () => {
    expect(route({ intent: intent({ direction: "APPROVE_BANK_TO_WALLET", bankCode: "absa" }) }).rail).toBe("BANK_USSD_RAIL");
    expect(route({ intent: intent({ direction: "APPROVE_BANK_TO_WALLET", bankCode: "gcb" }) }).rail).toBe("UNAVAILABLE");
  });

  it("Open Banking only with an enabled adapter and an active consent of the right scope", () => {
    const consent: OpenBankingConsent = {
      consentId: "c1",
      bankCode: "eco",
      scopes: ["balances:read"],
      grantedAtIso: "2026-12-01T00:00:00Z",
      expiresAtIso: "2027-03-01T00:00:00Z",
      revokedAtIso: null,
      audit: [],
    };
    const balance = intent({ direction: "BALANCE", bankCode: "eco" });
    const ob = (over: Partial<NonNullable<BankRouteInput["openBanking"]>>) => ({ enabled: true, consents: [consent], nowIso: "2026-12-19T10:00:00Z", ...over });
    expect(route({ intent: balance, openBanking: ob({}) }).rail).toBe("OPEN_BANKING_FUTURE_ADAPTER");
    expect(route({ intent: balance, openBanking: ob({ enabled: false }) }).rail).toBe("BANK_USSD_RAIL");
    expect(route({ intent: balance, openBanking: ob({ nowIso: "2027-04-01T00:00:00Z" }) }).rail).toBe("BANK_USSD_RAIL");
    expect(route({ intent: balance, openBanking: ob({ consents: [{ ...consent, revokedAtIso: "2026-12-10T00:00:00Z" }] }) }).rail).toBe("BANK_USSD_RAIL");
    // A balance consent doesn't allow a payment.
    expect(route({ intent: intent({ direction: "BANK_TO_MOMO", bankCode: "eco" }), openBanking: ob({}) }).rail).toBe("BANK_USSD_RAIL");
  });

  it("a bank code the check couldn't confirm is never dialled: the person uses the bank's app", () => {
    for (const bankCode of ["scb", "sg", "umb", "fiaseman"]) {
      const r = route({ isOnline: false, intent: intent({ direction: "BANK_TO_MOMO", bankCode }) });
      expect(r.rail).toBe("BANK_APP_ASSIST_RAIL");
      expect(r.telUrl).toBeUndefined();
      expect(r.reason).toMatch(/isn't confirmed/);
    }
    expect(route({ intent: intent({ bankCode: "scb" }) }).verification).toBe("not_found");
    expect(route({ intent: intent({ bankCode: "fiaseman" }) }).verification).toBe("conflict");
  });

  it("every decision says how the bank's code was checked", () => {
    expect(route({ isOnline: false, intent: intent({ direction: "BALANCE", bankCode: "zen" }) })).toMatchObject({ rail: "BANK_USSD_RAIL", verification: "official", telUrl: "tel:*966%23" });
    expect(route({ isOnline: false, intent: intent({ direction: "BALANCE", bankCode: "cal" }) }).verification).toBe("third_party");
  });

  it("an unknown bank is unavailable", () => {
    expect(route({ intent: intent({ bankCode: "nope" }) }).rail).toBe("UNAVAILABLE");
  });
});

describe("stuck transfers and the dispute dossier", () => {
  const txn: BankTxn = {
    txnRef: "VF-20261219-0001",
    sourceRail: "LICENSED_API_GIP_RAIL",
    destRail: "BANK",
    bankCode: "gcb",
    accountNumber: "1234567890123",
    amountGhs: 50,
    submittedAtIso: "2026-12-19T10:00:00.000Z",
    status: "SUBMITTED",
  };

  it("a timeout locks the transfer for 30 minutes and it is never resent", () => {
    const locked = lockForReconcile(txn, "2026-12-19T10:01:00.000Z");
    expect(locked).toMatchObject({ status: "PENDING_GIP_RECONCILE", reconcileAfterIso: "2026-12-19T10:31:00.000Z" });
    expect(mayRetry(locked)).toBe(false);
    // Locking again keeps the first window.
    expect(lockForReconcile(locked, "2026-12-19T10:20:00.000Z").reconcileAfterIso).toBe("2026-12-19T10:31:00.000Z");
  });

  it("only a known failure may be tried again", () => {
    expect(mayRetry({ ...txn, status: "FAILED" })).toBe(true);
    expect(mayRetry({ ...txn, status: "SUCCESS" })).toBe(false);
    expect(lockForReconcile({ ...txn, status: "SUCCESS" }, "2026-12-19T10:01:00.000Z").status).toBe("SUCCESS");
  });

  it("the USSD reply is redacted: nothing after a PIN prompt, long numbers masked", () => {
    expect(redactUssdSnippet("Send GHS 50 to 1234567890123 at GCB. Enter PIN to confirm 1234")).toBe("Send GHS 50 to •••0123 at GCB. Enter");
    expect(redactUssdSnippet(null)).toBeNull();
  });

  it("the dossier is masked, locked and honest about the bank's number", () => {
    const d = buildBankDisputeDossier(txn, "TIMEOUT", "Request timed out. Ref 98765432101", "2026-12-19T10:01:00.000Z");
    expect(d).toMatchObject({
      txnRef: "VF-20261219-0001",
      maskedAccountLast4: "••• 0123",
      errorClass: "TIMEOUT",
      status: "PENDING_GIP_RECONCILE",
      ussdResponseSnippetRedacted: "Request timed out. Ref •••2101",
      bankTollFreeLookup: { bankCode: "gcb", bankName: "GCB Bank", phone: null },
    });
    expect(JSON.stringify(d)).not.toContain("1234567890123");
  });
});
