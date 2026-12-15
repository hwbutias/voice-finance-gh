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

    let state = session.getState();
    expect(state.phase).toBe("clarification");
    expect(state.transcript).toBe("Send Ama 100 cedis");
    expect(state.options).toEqual([
      { contactId: "c1", name: "Ama Mensah", masked: "055 ••• 0487", network: "MTN" },
      { contactId: "c2", name: "Ama Boateng", masked: "020 ••• 4567", network: "Telecel" },
    ]);

    await session.chooseRecipient("c1");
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
    expect(session.getState().phase).toBe("prepared");
    expect(session.getState().prepared?.recipientName).toBe("Ama Mensah");
  });

  it("a code-switched phrase is detected as mixed English + Twi", async () => {
    const session = instant();
    await session.start("code-switch");
    expect(session.getState().language).toBe("mixed");
    await session.chooseRecipient("c2");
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
    expect(session.getState().phase).toBe("prepared");
  });
});
