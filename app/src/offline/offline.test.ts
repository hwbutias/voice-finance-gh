import { describe, expect, it } from "vitest";
import { cedis } from "../../../src/money.js";
import { LocalGateway } from "../voice/gateway";
import { VoiceSession } from "../voice/session";
import { Connectivity, withConnectivity } from "./connectivity";
import { DraftStore, draftIntent, MAX_DRAFTS } from "./drafts";

const memory = () => {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
};
const ACCOUNTS = ["mtn-momo-main", "telecel-cash-main", "gcb-savings", "at-money-main"];

describe("payment drafts (kept on this device)", () => {
  it("checks the number and amount on the device, keeps drafts newest first, and survives a reload", () => {
    const storage = memory();
    const drafts = new DraftStore(storage, () => new Date("2026-12-17T08:00:00Z"));
    expect(drafts.add({ phone: "12345", amount: "20" })).toEqual({ ok: false, error: "phone_invalid" });
    expect(drafts.add({ phone: "0558800487", amount: "0" })).toEqual({ ok: false, error: "amount_invalid" });
    expect(drafts.add({ phone: "0558800487", amount: "twenty" })).toEqual({ ok: false, error: "amount_invalid" });
    expect(drafts.add({ phone: "0558800487", amount: "20", note: "x".repeat(141) })).toEqual({ ok: false, error: "note_too_long" });

    const first = drafts.add({ phone: "055 880 0487", label: "Ama", amount: "45.50", note: "School fees" });
    const second = drafts.add({ phone: "+233201234567", amount: "GH₵10", sourceAccountId: "mtn-momo-main" });
    expect(first.ok && second.ok).toBe(true);
    expect(drafts.getState().map((d) => [d.national, d.amountMinor, d.label, d.sourceAccountId, d.note])).toEqual([
      ["0201234567", cedis(10), null, "mtn-momo-main", null],
      ["0558800487", 4550, "Ama", null, "School fees"],
    ]);
    expect(new DraftStore(storage).getState()).toHaveLength(2);

    drafts.remove(drafts.getState()[0]!.id);
    expect(drafts.getState().map((d) => d.national)).toEqual(["0558800487"]);
    drafts.clear();
    expect(new DraftStore(storage).getState()).toEqual([]);
  });

  it("holds a limited number, and ignores a damaged store", () => {
    const storage = memory();
    const drafts = new DraftStore(storage);
    for (let i = 0; i < MAX_DRAFTS; i++) drafts.add({ phone: "0558800487", amount: "1" });
    expect(drafts.add({ phone: "0558800487", amount: "1" })).toEqual({ ok: false, error: "too_many" });
    storage.setItem("paymentDrafts", "{not json");
    expect(new DraftStore(storage).getState()).toEqual([]);
  });

  it("becomes an ordinary request for the assistant's checks; a disconnected account is asked about again", () => {
    const drafts = new DraftStore(memory());
    const r = drafts.add({ phone: "0558800487", amount: "20", sourceAccountId: "old-account" });
    if (!r.ok) throw new Error("not added");
    const intent = draftIntent(r.draft, ACCOUNTS)!;
    expect(intent).toMatchObject({ intent: "money_transfer", amountMinor: cedis(20), sourceAccountId: null, recipient: { type: "phone_number", e164: "+233558800487" }, status: "draft", requiresConfirmation: true });
  });
});

describe("connectivity", () => {
  it("follows the browser's online and offline events", () => {
    const handlers = new Map<string, () => void>();
    const c = new Connectivity(true, { addEventListener: (t: string, h: () => void) => void handlers.set(t, h), removeEventListener: () => {} } as never);
    let changes = 0;
    c.subscribe(() => changes++);
    handlers.get("offline")!();
    expect(c.getState()).toBe(false);
    handlers.get("offline")!();
    handlers.get("online")!();
    expect([c.getState(), changes]).toEqual([true, 2]);
  });
});

describe("offline, nothing is paid (in the demo too)", () => {
  it("the draft goes through the usual steps when online, and is refused at the provider step when offline", async () => {
    let online = false;
    const gateway = withConnectivity(new LocalGateway(), () => online);
    expect((await gateway.balances()).length).toBeGreaterThan(0); // reading cached demo balances is fine
    const drafts = new DraftStore(memory());
    const r = drafts.add({ phone: "0558800487", amount: "20", sourceAccountId: "telecel-cash-main" });
    if (!r.ok) throw new Error("not added");
    const intent = draftIntent(r.draft, ACCOUNTS)!;

    const offlineSession = new VoiceSession({ delay: async () => {}, gateway });
    await offlineSession.fromDraft(intent, "GH₵20 to 055 880 0487");
    expect(offlineSession.getState()).toMatchObject({ phase: "failure", result: { reason: "offline" }, prepared: null });

    online = true;
    const session = new VoiceSession({ delay: async () => {}, gateway });
    await session.fromDraft(intent, "GH₵20 to 055 880 0487");
    const state = session.getState();
    // The same confirm card as a spoken request: the provider's registered name and fee, and nothing sent yet.
    expect(state.phase).toBe("prepared");
    expect(state.prepared).toMatchObject({ amount: cedis(20), recipientName: "Ama Mensah" });
    expect(state.messages[0]).toEqual({ from: "user", text: "GH₵20 to 055 880 0487" });

    online = false;
    await session.confirm();
    expect(session.getState()).toMatchObject({ phase: "failure", result: { reason: "offline" } });
  });
});
