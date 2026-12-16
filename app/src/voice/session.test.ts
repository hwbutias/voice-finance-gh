import { describe, expect, it } from "vitest";
import { cedis } from "../../../src/money.js";
import { matchContacts } from "./contacts";
import { PHASES, sessionAt, VoiceSession, type AssistantMessage } from "./session";

const instant = () => new VoiceSession({ delay: async () => {} });

function lastAssistant(session: VoiceSession): AssistantMessage | undefined {
  const messages = session.getState().messages.filter((m) => m.from === "assistant");
  const last = messages[messages.length - 1];
  return last?.from === "assistant" ? last.message : undefined;
}

describe("matchContacts() (on-device)", () => {
  it("finds both Amas by first name", () => {
    expect(matchContacts("ama").map((c) => c.name)).toEqual(["Ama Mensah", "Ama Boateng"]);
  });
  it("matches a surname and ignores partial middles", () => {
    expect(matchContacts("Mensah").map((c) => c.name)).toEqual(["Ama Mensah"]);
    expect(matchContacts("ensah")).toEqual([]);
  });
});

describe("happy path: 'Send Ama 100 cedis'", () => {
  it("asks which Ama, prepares a verified transfer, and succeeds only after provider approval", async () => {
    const session = instant();
    await session.start("send-ama");

    // Which Ama first: the routes depend on who is paid.
    let state = session.getState();
    expect(state.phase).toBe("clarification");
    expect(state.transcript).toBe("Send Ama 100 cedis");
    expect(state.options).toEqual([
      { contactId: "c1", name: "Ama Mensah", masked: "055 ••• 0487", network: "MTN" },
      { contactId: "c2", name: "Ama Boateng", masked: "020 ••• 4567", network: "Telecel" },
    ]);
    await session.chooseAccount("telecel-cash-main"); // ignored: not the question being asked
    await session.chooseRecipient("c1");

    // No account named: the assistant asks which one, with each provider's quote, never picks silently (ROUTE-001).
    state = session.getState();
    expect(state.phase).toBe("clarification");
    expect(state.accounts.map((a) => [a.name, a.fee, a.arrival, a.status, a.recommended])).toEqual([
      ["MTN MoMo", cedis(1), "instant", "ok", true],
      ["Telecel Cash", cedis(1), "instant", "ok", false],
      ["GCB Savings", cedis(1), "within_minutes", "ok", false],
      ["AT Money", null, null, "insufficient", false],
    ]);
    expect(lastAssistant(session)).toEqual({ kind: "choose_account", amount: cedis(100), cheapest: { name: "MTN MoMo", fee: cedis(1) }, defaultCannot: null });
    await session.chooseAccount("at-money-main"); // can't pay: ignored
    expect(session.getState().phase).toBe("clarification");
    await session.chooseAccount("telecel-cash-main");

    state = session.getState();
    expect(state.phase).toBe("prepared");
    expect(state.prepared).toEqual({
      amount: cedis(100),
      fee: cedis(1),
      total: cedis(101),
      recipientName: "Ama Mensah",
      recipientMasked: "055 ••• 0487",
      network: "MTN",
      sourceName: "Telecel Cash",
      expectedName: null,
      risk: { level: "caution", signals: [{ code: "new_recipient" }], acknowledged: false },
      route: { how: "chosen", cheapest: false, usable: 3, arrival: "instant" },
      cheaper: null,
    });
    expect(state.transaction?.status).toBe("awaiting_confirmation");

    await session.confirm();
    state = session.getState();
    expect(state.phase).toBe("authentication");
    expect(state.authorisation?.instructions).toMatch(/^DEMO ONLY/);
    expect(state.transaction?.status).toBe("awaiting_authentication");

    await session.approve();
    state = session.getState();
    expect(state.phase).toBe("success");
    expect(state.transaction?.status).toBe("successful");
    expect(state.result).toMatchObject({ status: "successful", retryAllowed: false });
  });

  it("an unsaved number skips the 'which Ama' question", async () => {
    const session = instant();
    await session.start("unsaved-number");
    await session.chooseAccount("telecel-cash-main");
    expect(session.getState().phase).toBe("prepared");
    expect(session.getState().prepared?.recipientName).toBe("Ama Mensah");
  });

  it("a code-switched phrase is detected as mixed English + Twi", async () => {
    const session = instant();
    await session.start("code-switch");
    expect(session.getState().language).toBe("mixed");
    await session.chooseRecipient("c2");
    await session.chooseAccount("telecel-cash-main");
    expect(session.getState().prepared).toMatchObject({ amount: cedis(50), recipientName: "Ama Boateng", network: "Telecel" });
  });
});

describe("safety rules", () => {
  it("changing the amount voids the confirmation and re-quotes the fee", async () => {
    const session = await sessionAt("prepared");
    await session.changeAmount(cedis(150), "Make it 150 cedis");
    const state = session.getState();
    expect(state.phase).toBe("prepared");
    expect(state.changed).toBe(true);
    expect(state.prepared).toMatchObject({ amount: cedis(150), fee: cedis(1) + 50, total: cedis(151) + 50 });
    expect(lastAssistant(session)).toEqual({ kind: "details_changed" });
    // The history shows it went back to draft before being confirmed again.
    expect(state.transaction?.history.map((h) => h.to)).toContain("draft");
  });

  it("the microphone cannot start during authentication", async () => {
    const session = await sessionAt("authentication");
    await session.start("send-ama");
    expect(session.getState().phase).toBe("authentication");
  });

  it("declining on the provider prompt fails safely and allows a retry", async () => {
    const session = await sessionAt("authentication");
    await session.decline();
    expect(session.getState().phase).toBe("failure");
    expect(session.getState().result).toMatchObject({ reason: "declined", retryAllowed: true });
    expect(session.getState().transaction?.status).toBe("failed");
  });

  it.each(["pending", "unknown"] as const)("a %s outcome blocks retry (money may be moving)", async (outcome) => {
    const session = await sessionAt("authentication");
    session.setNextOutcome(outcome);
    await session.approve();
    const state = session.getState();
    expect(state.phase).toBe("failure");
    expect(state.result).toMatchObject({ status: outcome, retryAllowed: false });
    expect(lastAssistant(session)).toEqual({ kind: "delayed" });
  });

  it("a failed outcome allows retry", async () => {
    const session = await sessionAt("authentication");
    session.setNextOutcome("failed");
    await session.approve();
    expect(session.getState().result).toMatchObject({ status: "failed", retryAllowed: true });
  });

  it("cancelling before submission sends nothing", async () => {
    const session = await sessionAt("prepared");
    session.cancel();
    const state = session.getState();
    expect(state.phase).toBe("ready");
    expect(state.transaction?.status).toBe("cancelled");
    expect(lastAssistant(session)).toEqual({ kind: "cancelled" });
  });

  it("cancelling while listening stops the run", async () => {
    let release: () => void = () => {};
    const session = new VoiceSession({ delay: () => new Promise<void>((r) => (release = r)) });
    const running = session.start("send-ama");
    await new Promise((r) => setTimeout(r, 0)); // let it reach the first word
    expect(session.getState().phase).toBe("listening");
    expect(session.getState().transcript).toBe("Send");
    session.cancel();
    release();
    await running;
    expect(session.getState().phase).toBe("ready");
  });
});

describe("sessionAt() for the prototype state switcher", () => {
  it.each(PHASES)("can jump to %s", async (phase) => {
    expect((await sessionAt(phase)).getState().phase).toBe(phase);
  });

  it("after a jump, the session continues normally", async () => {
    const session = await sessionAt("processing");
    expect(session.getState().phase).toBe("processing");
    session.reset();
    await session.start("unsaved-number");
    await session.chooseAccount("telecel-cash-main");
    expect(session.getState().phase).toBe("prepared");
  });
});

describe("delayed payments: status checks and disputes (addendum §2)", () => {
  async function pendingSession() {
    const session = await sessionAt("authentication");
    session.setNextOutcome("pending");
    await session.approve();
    return session;
  }

  it("records the provider's submit response as evidence", async () => {
    const session = await pendingSession();
    expect(session.getState().callbacks).toEqual([
      expect.objectContaining({ status: "pending", channel: "submit_response" }),
    ]);
  });

  it("checking status while still pending keeps retry locked and records the query", async () => {
    const session = await pendingSession();
    await session.checkStatus();
    const state = session.getState();
    expect(state.phase).toBe("failure");
    expect(state.result).toMatchObject({ status: "pending", retryAllowed: false });
    expect(state.callbacks.map((c) => c.channel)).toEqual(["submit_response", "status_query"]);
    expect(lastAssistant(session)).toEqual({ kind: "still_pending" });
  });

  it("when the provider settles successfully, a status check completes the payment", async () => {
    const session = await pendingSession();
    session.simulateSettlement("successful");
    await session.checkStatus();
    expect(session.getState().phase).toBe("success");
    expect(session.getState().transaction?.status).toBe("successful");
  });

  it("when the provider settles as failed, a status check fails it and allows retry", async () => {
    const session = await pendingSession();
    session.simulateSettlement("failed");
    await session.checkStatus();
    expect(session.getState().transaction?.status).toBe("failed");
    expect(session.getState().result).toMatchObject({ status: "failed", reason: "refunded", retryAllowed: true });
    expect(lastAssistant(session)).toEqual({ kind: "failed", reason: "refunded" });
  });

  it("builds a dossier with masked parties and all evidence", async () => {
    const session = await pendingSession();
    await session.checkStatus();
    const result = session.buildDossier(new Date("2026-12-15T12:00:00Z"));
    if (!result?.ok) throw new Error("expected a dossier");
    const d = result.dossier;
    expect(d.reason).toBe("debited_not_credited");
    expect(d.transaction).toMatchObject({ amountMinor: 10_000, feeMinor: 100, totalMinor: 10_100, status: "pending" });
    expect(d.source).toEqual({ institutionCode: "DEMO-TELECEL-CASH", institutionName: "Telecel Cash", accountMasked: "020 ••• 4321" });
    expect(d.destination).toEqual({ institutionCode: "DEMO-MTN", institutionName: "MTN", accountMasked: "055 ••• 0487" });
    expect(d.providerCallbacks).toHaveLength(2);
    expect(d.retryLocked).toBe(true);
  });

  it("submitting the dispute opens it once, and a later settlement resolves it", async () => {
    const session = await pendingSession();
    session.submitDispute();
    let state = session.getState();
    expect(state.transaction?.status).toBe("disputed");
    expect(state.dispute?.caseId).toBe("DEMO-CASE-1");
    expect(lastAssistant(session)).toEqual({ kind: "dispute_submitted", caseId: "DEMO-CASE-1" });

    session.submitDispute(); // a second tap changes nothing
    expect(session.getState().transaction?.history.filter((h) => h.to === "disputed")).toHaveLength(1);

    session.simulateSettlement("failed"); // provider refunds
    await session.checkStatus();
    state = session.getState();
    expect(state.transaction?.status).toBe("failed");
    expect(state.transaction?.history.map((h) => h.event)).toContain("dispute_resolved");
  });

  it("a successful payment offers no status check", async () => {
    const session = await sessionAt("success");
    await session.checkStatus();
    expect(session.getState().phase).toBe("success");
  });
});
