import { describe, expect, it } from "vitest";
import {
  createTransaction,
  isSafeToRetry,
  transition,
  type Transaction,
  type TransactionEvent,
} from "../src/lifecycle.js";
import { cedis, pesewas } from "../src/money.js";

const NOW = new Date("2026-12-15T10:00:00Z");

const DETAILS = {
  amount: cedis(100),
  fee: pesewas(75),
  sourceAccountId: "telecel-cash",
  recipientId: "ama-mensah",
};

/** Apply events in order; fail the test immediately if any is refused. */
function run(tx: Transaction, ...events: TransactionEvent[]): Transaction {
  return events.reduce((current, event) => {
    const result = transition(current, event, NOW);
    if (!result.ok) throw new Error(`${event.type} refused: ${result.message}`);
    return result.transaction;
  }, tx);
}

const PREPARE: TransactionEvent[] = [
  { type: "start_validation" },
  { type: "recipient_verified" },
  { type: "request_confirmation" },
];
const CONFIRM_AND_AUTHORISE: TransactionEvent[] = [
  { type: "user_confirmed" },
  { type: "authorisation_approved", authorisationReference: "AUTH-1" },
];
const SUBMIT: TransactionEvent = { type: "submitted", providerReference: "PRV-1" };
const status = (s: "processing" | "successful" | "failed" | "pending" | "unknown"): TransactionEvent => ({
  type: "provider_status",
  status: s,
  providerReference: "PRV-1",
});

const fresh = () => createTransaction("tx-1", DETAILS);
const awaitingConfirmation = () => run(fresh(), ...PREPARE);
const authorised = () => run(fresh(), ...PREPARE, ...CONFIRM_AND_AUTHORISE);
const submitted = () => run(authorised(), SUBMIT);

describe("happy path", () => {
  it("goes from draft to successful only with provider confirmation", () => {
    const tx = run(fresh(), ...PREPARE, ...CONFIRM_AND_AUTHORISE, SUBMIT, status("processing"), status("successful"));

    expect(tx.status).toBe("successful");
    expect(tx.authorisationReference).toBe("AUTH-1");
    expect(tx.providerReference).toBe("PRV-1");
    expect(tx.history.map((h) => h.to)).toEqual([
      "validating",
      "recipient_verified",
      "awaiting_confirmation",
      "awaiting_authentication",
      "authorised",
      "submitted",
      "processing",
      "successful",
    ]);
    expect(tx.history[0]?.at).toBe(NOW.toISOString());
  });

  it("never mutates the transaction it was given", () => {
    const before = fresh();
    transition(before, { type: "start_validation" }, NOW);
    expect(before.status).toBe("draft");
    expect(before.history).toHaveLength(0);
  });
});

describe("events that are not allowed", () => {
  it.each<[string, () => Transaction, TransactionEvent]>([
    ["confirm a draft", fresh, { type: "user_confirmed" }],
    ["authorise before confirmation", awaitingConfirmation, { type: "authorisation_approved", authorisationReference: "A" }],
    ["submit before authorisation", awaitingConfirmation, SUBMIT],
    ["report success before submission", authorised, status("successful")],
    ["validate twice", () => run(fresh(), { type: "start_validation" }), { type: "start_validation" }],
  ])("cannot %s", (_label, make, event) => {
    const result = transition(make(), event, NOW);
    expect(result).toMatchObject({ ok: false, error: "event_not_allowed" });
  });

  it("success is only reachable through provider-driven events", () => {
    const states: Transaction[] = [
      fresh(),
      run(fresh(), { type: "start_validation" }),
      run(fresh(), { type: "start_validation" }, { type: "recipient_verified" }),
      awaitingConfirmation(),
      run(awaitingConfirmation(), { type: "user_confirmed" }),
      authorised(),
      submitted(),
      run(submitted(), status("processing")),
      run(submitted(), status("pending")),
      run(submitted(), status("unknown")),
      run(submitted(), status("failed")),
      run(fresh(), { type: "cancel" }),
      run(awaitingConfirmation(), { type: "expire" }),
      run(submitted(), status("pending"), { type: "open_dispute" }),
    ];
    const allEvents: TransactionEvent[] = [
      ...PREPARE,
      ...CONFIRM_AND_AUTHORISE,
      SUBMIT,
      { type: "validation_failed", reason: "x" },
      { type: "change_details", changes: { amount: cedis(1) } },
      { type: "authorisation_declined" },
      { type: "fee_quoted", fee: pesewas(1) },
      { type: "cancel" },
      { type: "expire" },
      { type: "open_dispute" },
      { type: "dispute_resolved", outcome: "successful" },
      { type: "reversal_confirmed", providerReference: "PRV-1" },
      status("successful"),
    ];
    // provider_status: the provider confirmed it. dispute_resolved: the dispute
    // process (bank/telco) confirmed it. Nothing else may produce success.
    const providerDriven = new Set(["provider_status", "dispute_resolved"]);

    for (const state of states) {
      for (const event of allEvents) {
        const result = transition(state, event, NOW);
        if (result.ok && result.transaction.status === "successful" && state.status !== "successful") {
          expect(providerDriven.has(event.type), `${event.type} from ${state.status}`).toBe(true);
        }
      }
    }
  });
});

describe("confirmation and changed details (PRD §10.3)", () => {
  it("changing the amount after confirming sends it back to draft and voids the confirmation", () => {
    const confirmed = run(awaitingConfirmation(), { type: "user_confirmed" });
    expect(confirmed.confirmedDetails).toEqual(DETAILS);

    const changed = run(confirmed, { type: "change_details", changes: { amount: cedis(150) } });
    expect(changed.status).toBe("draft");
    expect(changed.details.amount).toBe(cedis(150));
    expect(changed.confirmedDetails).toBeNull();
  });

  it.each([
    ["recipient", { recipientId: "kofi" }],
    ["source account", { sourceAccountId: "mtn-momo" }],
    ["fee", { fee: pesewas(150) }],
  ])("changing the %s also voids the confirmation", (_label, changes) => {
    const confirmed = run(awaitingConfirmation(), { type: "user_confirmed" });
    const changed = run(confirmed, { type: "change_details", changes });
    expect(changed.status).toBe("draft");
    expect(changed.confirmedDetails).toBeNull();
  });

  it("a 'change' to the same values does nothing", () => {
    const confirmed = run(awaitingConfirmation(), { type: "user_confirmed" });
    const same = run(confirmed, { type: "change_details", changes: { amount: cedis(100) } });
    expect(same).toBe(confirmed);
  });

  it("details are locked once authorised", () => {
    const result = transition(authorised(), { type: "change_details", changes: { amount: cedis(5) } }, NOW);
    expect(result).toMatchObject({ ok: false, error: "details_locked" });
  });

  it("cannot ask for confirmation before the fee is quoted", () => {
    const noFee = createTransaction("tx-2", { ...DETAILS, fee: null });
    const result = transition(run(noFee, { type: "start_validation" }, { type: "recipient_verified" }), { type: "request_confirmation" }, NOW);
    expect(result).toMatchObject({ ok: false, error: "fee_not_quoted" });
  });

  it("a fee quoted during preparation is recorded without a reset", () => {
    const noFee = createTransaction("tx-3", { ...DETAILS, fee: null });
    const tx = run(noFee, { type: "start_validation" }, { type: "recipient_verified" }, { type: "fee_quoted", fee: pesewas(100) });
    expect(tx.status).toBe("recipient_verified");
    expect(tx.details.fee).toBe(100);
    expect(run(tx, { type: "request_confirmation" }).status).toBe("awaiting_confirmation");
  });

  it("a new fee quote cannot slip in once confirmation is requested", () => {
    const result = transition(awaitingConfirmation(), { type: "fee_quoted", fee: pesewas(999) }, NOW);
    expect(result).toMatchObject({ ok: false, error: "event_not_allowed" });
  });

  it("failed validation returns to draft so details can be fixed", () => {
    const tx = run(fresh(), { type: "start_validation" }, { type: "validation_failed", reason: "incomplete number" });
    expect(tx.status).toBe("draft");
  });
});

describe("authorisation", () => {
  it("requires a non-empty authorisation reference", () => {
    const awaitingAuth = run(awaitingConfirmation(), { type: "user_confirmed" });
    const result = transition(awaitingAuth, { type: "authorisation_approved", authorisationReference: " " }, NOW);
    expect(result).toMatchObject({ ok: false, error: "missing_reference" });
  });

  it("a declined authorisation (e.g. wrong PIN at the provider) fails the transaction", () => {
    const tx = run(awaitingConfirmation(), { type: "user_confirmed" }, { type: "authorisation_declined" });
    expect(tx.status).toBe("failed");
  });

  it("requires a provider reference on submission", () => {
    const result = transition(authorised(), { type: "submitted", providerReference: "" }, NOW);
    expect(result).toMatchObject({ ok: false, error: "missing_reference" });
  });
});

describe("cancellation and expiry", () => {
  it.each<[string, () => Transaction]>([
    ["draft", fresh],
    ["awaiting confirmation", awaitingConfirmation],
    ["authorised", authorised],
  ])("can cancel when %s", (_label, make) => {
    expect(run(make(), { type: "cancel" }).status).toBe("cancelled");
  });

  it("cannot cancel after submission", () => {
    expect(transition(submitted(), { type: "cancel" }, NOW)).toMatchObject({ ok: false, error: "event_not_allowed" });
  });

  it("an approval can expire", () => {
    expect(run(awaitingConfirmation(), { type: "expire" }).status).toBe("expired");
  });

  it("a draft does not expire", () => {
    expect(transition(fresh(), { type: "expire" }, NOW).ok).toBe(false);
  });
});

describe("provider status events", () => {
  it("ignores a duplicate callback with the same status", () => {
    const success = run(submitted(), status("successful"));
    const again = transition(success, status("successful"), NOW);
    expect(again).toEqual({ ok: true, transaction: success });
  });

  it("refuses a contradictory status after a final one", () => {
    const success = run(submitted(), status("successful"));
    expect(transition(success, status("failed"), NOW)).toMatchObject({
      ok: false,
      error: "conflicting_provider_status",
    });
  });

  it("refuses a status for a different provider reference", () => {
    const result = transition(submitted(), { type: "provider_status", status: "successful", providerReference: "OTHER" }, NOW);
    expect(result).toMatchObject({ ok: false, error: "provider_reference_mismatch" });
  });

  it("unknown can later resolve to the real outcome", () => {
    expect(run(submitted(), status("unknown"), status("successful")).status).toBe("successful");
    expect(run(submitted(), status("pending"), status("failed")).status).toBe("failed");
  });
});

describe("retry safety (PRD §35: never blind-retry an unknown status)", () => {
  it.each(["submitted", "processing", "pending", "unknown", "successful"] as const)(
    "is NOT safe to retry when %s",
    (s) => {
      const tx = s === "submitted" ? submitted() : run(submitted(), status(s));
      expect(isSafeToRetry(tx)).toBe(false);
    },
  );

  it.each<[string, () => Transaction]>([
    ["failed", () => run(submitted(), status("failed"))],
    ["cancelled", () => run(fresh(), { type: "cancel" })],
    ["expired", () => run(awaitingConfirmation(), { type: "expire" })],
  ])("is safe to retry when %s", (_label, make) => {
    expect(isSafeToRetry(make())).toBe(true);
  });
});

describe("disputes and reversals (addendum §2)", () => {
  it("a pending (debited but unsettled) transaction can be disputed", () => {
    const tx = run(submitted(), status("pending"), { type: "open_dispute" });
    expect(tx.status).toBe("disputed");
  });

  it("a dispute can be resolved as reversed", () => {
    const tx = run(submitted(), status("unknown"), { type: "open_dispute" }, { type: "dispute_resolved", outcome: "reversed" });
    expect(tx.status).toBe("reversed");
  });

  it("a draft cannot be disputed", () => {
    expect(transition(fresh(), { type: "open_dispute" }, NOW).ok).toBe(false);
  });

  it("a successful transaction can be reversed with the matching provider reference", () => {
    const success = run(submitted(), status("successful"));
    expect(run(success, { type: "reversal_confirmed", providerReference: "PRV-1" }).status).toBe("reversed");
    expect(transition(success, { type: "reversal_confirmed", providerReference: "X" }, NOW)).toMatchObject({
      ok: false,
      error: "provider_reference_mismatch",
    });
  });

  it("reversed is final", () => {
    const reversed = run(submitted(), status("successful"), { type: "reversal_confirmed", providerReference: "PRV-1" });
    expect(transition(reversed, { type: "open_dispute" }, NOW).ok).toBe(false);
    expect(transition(reversed, { type: "cancel" }, NOW).ok).toBe(false);
  });
});

describe("automatic transfers under a mandate (smart automation)", () => {
  const verified = () => run(fresh(), { type: "start_validation" }, { type: "recipient_verified" });
  const mandate: TransactionEvent = { type: "mandate_authorised", mandateId: "MANDATE-1" };

  it("goes from preparation straight to authorised, and the history says it was by mandate", () => {
    const tx = run(verified(), mandate);
    expect(tx).toMatchObject({ status: "authorised", authorisationReference: "MANDATE-1", confirmedDetails: DETAILS });
    expect(tx.history.at(-1)).toMatchObject({ from: "recipient_verified", to: "authorised", event: "mandate_authorised" });
    // Then it is an ordinary payment: only the provider can make it successful.
    expect(run(tx, SUBMIT, status("successful")).status).toBe("successful");
  });

  it("needs the fee first", () => {
    const noFee = run(createTransaction("tx-2", { ...DETAILS, fee: null }), { type: "start_validation" }, { type: "recipient_verified" });
    expect(transition(noFee, mandate, NOW)).toMatchObject({ ok: false, error: "fee_not_quoted" });
  });

  it("needs a mandate reference", () => {
    expect(transition(verified(), { type: "mandate_authorised", mandateId: " " }, NOW)).toMatchObject({ ok: false, error: "missing_reference" });
  });

  it("can't skip a confirmation the user was already asked for, or apply twice", () => {
    expect(transition(awaitingConfirmation(), mandate, NOW)).toMatchObject({ ok: false, error: "event_not_allowed" });
    expect(transition(authorised(), mandate, NOW)).toMatchObject({ ok: false, error: "event_not_allowed" });
    expect(transition(fresh(), mandate, NOW)).toMatchObject({ ok: false, error: "event_not_allowed" });
  });

  it("details are locked once authorised by mandate; it can still be cancelled before submission", () => {
    const tx = run(verified(), mandate);
    expect(transition(tx, { type: "change_details", changes: { amount: cedis(5) } }, NOW)).toMatchObject({ ok: false, error: "details_locked" });
    expect(run(tx, { type: "cancel" }).status).toBe("cancelled");
  });
});
