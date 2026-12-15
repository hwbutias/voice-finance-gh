import { describe, expect, it } from "vitest";
import { buildDisputeDossier, dossierToText, maskIdentifier, type DossierInput, type ProviderCallback } from "../src/dispute.js";
import { createTransaction, transition, type Transaction, type TransactionEvent } from "../src/lifecycle.js";
import { cedis, pesewas } from "../src/money.js";

const T0 = Date.parse("2026-12-15T08:40:00Z");

/** Build a MoMo → bank transfer and apply events one minute apart. */
function transfer(...events: TransactionEvent[]): Transaction {
  let tx = createTransaction("TX-42", { amount: cedis(300), fee: pesewas(200), sourceAccountId: "mtn-momo-main", recipientId: "gcb-0011223344" });
  events.forEach((event, i) => {
    const result = transition(tx, event, new Date(T0 + i * 60_000));
    if (!result.ok) throw new Error(result.message);
    tx = result.transaction;
  });
  return tx;
}

const TO_SUBMITTED: TransactionEvent[] = [
  { type: "start_validation" },
  { type: "recipient_verified" },
  { type: "request_confirmation" },
  { type: "user_confirmed" },
  { type: "authorisation_approved", authorisationReference: "AUTH-9" },
  { type: "submitted", providerReference: "MTN-REF-777" },
];
const status = (s: "pending" | "unknown" | "failed" | "successful"): TransactionEvent => ({
  type: "provider_status",
  status: s,
  providerReference: "MTN-REF-777",
});

const callbacks: ProviderCallback[] = [
  { receivedAt: "2026-12-15T08:45:05Z", providerReference: "MTN-REF-777", status: "pending", channel: "submit_response" },
  { receivedAt: "2026-12-15T09:15:00Z", providerReference: "MTN-REF-777", status: "pending", channel: "status_query" },
];

function input(tx: Transaction, extra: Partial<DossierInput> = {}): DossierInput {
  return {
    transaction: tx,
    source: { institutionCode: "DEMO-MTN", institutionName: "MTN MoMo", identifier: "0558800487" },
    destination: { institutionCode: "DEMO-GCB", institutionName: "GCB Bank", identifier: "0011223344556" },
    callbacks,
    dossierId: "DSP-1",
    now: new Date("2026-12-15T10:00:00Z"),
    ...extra,
  };
}

function dossierOf(tx: Transaction, extra: Partial<DossierInput> = {}) {
  const result = buildDisputeDossier(input(tx, extra));
  if (!result.ok) throw new Error(result.message);
  return result.dossier;
}

describe("maskIdentifier()", () => {
  it.each([
    ["0558800487", "055 ••• 0487"],
    ["+233 55 880 0487", "055 ••• 0487"],
    ["0011223344556", "••• 4556"],
    ["123", "••••"],
    ["055 ••• 0487", "055 ••• 0487"], // already masked: unchanged
    ["••• 1021304050607", "••• 0607"], // "masked" but still showing the full number: masked again
  ])("masks %j as %j", (raw, masked) => {
    expect(maskIdentifier(raw)).toBe(masked);
  });
});

describe("buildDisputeDossier(): debited but not credited (pending)", () => {
  const dossier = dossierOf(transfer(...TO_SUBMITTED, status("pending")));

  it("captures the fields the addendum requires", () => {
    expect(dossier.transaction).toEqual({
      internalId: "TX-42",
      providerReference: "MTN-REF-777",
      authorisationReference: "AUTH-9",
      status: "pending",
      currency: "GHS",
      amountMinor: 30_000,
      feeMinor: 200,
      totalMinor: 30_200,
      submittedAt: "2026-12-15T08:45:00.000Z",
      lastUpdatedAt: "2026-12-15T08:46:00.000Z",
    });
    expect(dossier.source).toEqual({ institutionCode: "DEMO-MTN", institutionName: "MTN MoMo", accountMasked: "055 ••• 0487" });
    expect(dossier.destination).toEqual({ institutionCode: "DEMO-GCB", institutionName: "GCB Bank", accountMasked: "••• 4556" });
    expect(dossier.reason).toBe("debited_not_credited");
    expect(dossier.retryLocked).toBe(true);
    expect(dossier.generatedAt).toBe("2026-12-15T10:00:00.000Z");
  });

  it("includes every lifecycle event and provider callback, in order", () => {
    expect(dossier.events.map((e) => e.to)).toEqual([
      "validating", "recipient_verified", "awaiting_confirmation", "awaiting_authentication", "authorised", "submitted", "pending",
    ]);
    expect(dossier.providerCallbacks).toEqual(callbacks);
  });

  it("writes a plain summary for the support agent", () => {
    expect(dossier.summary).toBe(
      "GH₵300.00 (fee GH₵2.00) from MTN MoMo 055 ••• 0487 to GCB Bank ••• 4556, submitted 2026-12-15 08:45 UTC, " +
        "provider reference MTN-REF-777. Funds appear to have been debited from the source, but no credit " +
        "confirmation has been received from the destination institution.",
    );
  });

  it("never contains a full account or phone number", () => {
    const everything = JSON.stringify(dossier) + dossierToText(dossier);
    expect(everything).not.toContain("0558800487");
    expect(everything).not.toContain("0011223344556");
  });

  it("survives a JSON round trip (it is the API request body)", () => {
    expect(JSON.parse(JSON.stringify(dossier))).toEqual(dossier);
  });
});

describe("reasons", () => {
  it.each([
    ["unknown", "status_unknown", true],
    ["failed", "failed_after_debit", false],
    ["successful", "recipient_not_credited", true], // retrying a success would pay twice
  ] as const)("a %s transaction has reason %s", (s, reason, locked) => {
    const dossier = dossierOf(transfer(...TO_SUBMITTED, status(s)));
    expect(dossier.reason).toBe(reason);
    expect(dossier.retryLocked).toBe(locked);
  });

  it("an already-disputed transaction keeps the reason it was disputed for", () => {
    const dossier = dossierOf(transfer(...TO_SUBMITTED, status("unknown"), { type: "open_dispute" }));
    expect(dossier.transaction.status).toBe("disputed");
    expect(dossier.reason).toBe("status_unknown");
  });
});

describe("refusals", () => {
  it("refuses a transaction that was never submitted", () => {
    const result = buildDisputeDossier(input(transfer(...TO_SUBMITTED.slice(0, 3))));
    expect(result).toMatchObject({ ok: false, error: "not_disputable" });
  });

  it("refuses a cancelled transaction", () => {
    expect(buildDisputeDossier(input(transfer({ type: "cancel" })))).toMatchObject({ ok: false, error: "not_disputable" });
  });

  it("refuses a failed transaction that never reached the provider (declined at approval)", () => {
    const declined = transfer(...TO_SUBMITTED.slice(0, 4), { type: "authorisation_declined" });
    expect(buildDisputeDossier(input(declined))).toMatchObject({ ok: false, error: "not_submitted" });
  });

  it("refuses evidence from another transaction", () => {
    const tx = transfer(...TO_SUBMITTED, status("pending"));
    const wrong: ProviderCallback[] = [{ ...callbacks[0]!, providerReference: "OTHER-REF" }];
    expect(buildDisputeDossier(input(tx, { callbacks: wrong }))).toMatchObject({ ok: false, error: "callback_mismatch" });
  });
});

describe("dossierToText()", () => {
  it("lists the key facts, events and callbacks", () => {
    const text = dossierToText(dossierOf(transfer(...TO_SUBMITTED, status("pending"))));
    expect(text).toContain("DISPUTE DOSSIER DSP-1");
    expect(text).toContain("Provider reference: MTN-REF-777");
    expect(text).toContain("Total: GH₵302.00 (30200 pesewas)");
    expect(text).toContain("Source: MTN MoMo [DEMO-MTN] 055 ••• 0487");
    expect(text).toContain("Retry locked: yes (no duplicate sent)");
    expect(text).toContain("2026-12-15 08:45 UTC  authorised -> submitted  (submitted)");
    expect(text).toContain("2026-12-15 09:15 UTC  pending  via status_query");
  });

  it("says when no callbacks were received", () => {
    const text = dossierToText(dossierOf(transfer(...TO_SUBMITTED, status("unknown")), { callbacks: [] }));
    expect(text).toContain("Provider callbacks:\n  none received");
  });
});
