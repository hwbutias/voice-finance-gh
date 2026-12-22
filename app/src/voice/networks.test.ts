import { describe, expect, it } from "vitest";
import type { TextAnswer, TextAssistant } from "./assistant";
import { pesewas } from "../../../src/money";
import { assistantText } from "../i18n";
import { LocalGateway } from "./gateway";
import { checklistFor } from "./guided";
import { forNetwork, networkIn, ussdAvailable, ussdCode, type MomoNetwork } from "./ussd";
import { VoiceSession, type AssistantMessage } from "./session";

const draft = (overrides: Record<string, unknown> = {}) => ({
  intent: "money_transfer",
  language: "en",
  currency: "GHS",
  amount_minor: 2000,
  source_account_id: null,
  recipient: { type: "phone_number", e164: "+233201234567", national: "0201234567" },
  reference: null,
  missing_fields: [],
  requires_recipient_verification: true,
  requires_confirmation: true,
  requires_authentication: true,
  status: "draft",
  ...overrides,
});
class Always implements TextAssistant {
  constructor(private readonly answer: TextAnswer) {}
  async kind() {
    return "demo_rules" as const;
  }
  async interpret() {
    return this.answer;
  }
}
const noAccounts = Object.assign(new LocalGateway(), { balances: async () => [] });
function make(saved: MomoNetwork | null, answer: TextAnswer = { ok: true, draft: draft() }) {
  const store = { value: saved, get: () => store.value, set: (n: MomoNetwork) => void (store.value = n) };
  const voice = new VoiceSession({ delay: async () => {}, assistant: new Always(answer), gateway: noAccounts, ussd: true, unavailable: ["bills", "cash", "rules", "bank"], momoNetwork: store });
  return { voice, store };
}
const last = (s: VoiceSession): AssistantMessage | undefined => {
  const m = s.getState().messages.filter((x) => x.from === "assistant").at(-1);
  return m?.from === "assistant" ? m.message : undefined;
};

describe("each network's codes", () => {
  it("MTN *170#, Telecel Cash and AT Money *110#, and only confirmed extras", () => {
    expect(ussdCode("send", "mtn")).toBe("*170#");
    expect(ussdCode("send", "telecel")).toBe("*110#");
    expect(ussdCode("send", "at")).toBe("*110#");
    expect(ussdCode("data", "telecel")).toBe("*700#");
    expect(ussdCode("data", "at")).toBe("*111#");
    expect(ussdAvailable("loan", "telecel")).toBe(false);
    expect(ussdAvailable("mashup", "at")).toBe(false);
  });
  it("knows the names people use, old and new", () => {
    expect(networkIn("Telecel")).toBe("telecel");
    expect(networkIn("I'm on Vodafone")).toBe("telecel");
    expect(networkIn("AirtelTigo")).toBe("at");
    expect(networkIn("AT")).toBe("at");
    expect(networkIn("send 20 with MTN")).toBe("mtn");
    expect(networkIn("send 20 cedis at 5pm")).toBeNull();
    expect(networkIn("MTN or Telecel")).toBeNull();
  });
  it("MTN's wording reads right for another network", () => {
    expect(forNetwork("Open your MTN MoMo menu (*170#) and type your PIN on MTN's screen.", "telecel")).toBe("Open your Telecel Cash menu (*110#) and type your PIN on Telecel's screen.");
    expect(forNetwork("MTN", "mtn")).toBe("MTN");
  });
  it("Telecel's send steps come from its own page; AT's menu is followed by the person", () => {
    const send = { amount: pesewas(2000), national: "0201234567", reference: null };
    const telecel = checklistFor({ code: "*110#", purpose: "send", send, network: "telecel" }).map((i) => ("option" in i ? i.option : i.kind));
    expect(telecel.join(" | ")).toMatch(/Send Money.*Telecel Cash User/);
    expect(checklistFor({ code: "*110#", purpose: "send", send, network: "at" })).toEqual([]);
  });
});

describe("asked once, then remembered", () => {
  it("asks which network before the first send, then carries on with that network's menu", async () => {
    const { voice, store } = make(null);
    await voice.ask("Send 20 cedis to 020 123 4567");
    expect(last(voice)).toEqual({ kind: "which_network" });
    expect(voice.getState().networkQuestion).toBe(true);
    await voice.chooseNetwork("telecel");
    expect(store.value).toBe("telecel");
    expect(last(voice)).toMatchObject({ kind: "ussd_confirm", handoff: { code: "*110#", network: "telecel" } });
    const text = assistantText(last(voice)!, "en");
    expect(text).toContain("Telecel Cash");
    expect(text).not.toContain("MTN");
  });

  it("a typed answer works too, and the next send doesn't ask again", async () => {
    const { voice } = make(null);
    await voice.ask("Send 20 cedis to 020 123 4567");
    await voice.ask("AirtelTigo");
    expect(last(voice)).toMatchObject({ kind: "ussd_confirm", handoff: { code: "*110#", network: "at" } });
    await voice.ask("no");
    await voice.ask("Send 20 cedis to 020 123 4567");
    expect(last(voice)).toMatchObject({ kind: "ussd_confirm", handoff: { network: "at" } });
  });

  it("a network named in the request is used and remembered", async () => {
    const { voice, store } = make("mtn");
    await voice.ask("Send 20 cedis to 020 123 4567 with Telecel");
    expect(last(voice)).toMatchObject({ kind: "ussd_confirm", handoff: { code: "*110#", network: "telecel" } });
    expect(store.value).toBe("telecel");
  });

  it("'My network is AT' changes it", async () => {
    const { voice, store } = make("mtn");
    await voice.ask("My network is AT");
    expect(last(voice)).toEqual({ kind: "network_set", network: "at" });
    expect(store.value).toBe("at");
  });

  it("no made-up code: Mashup is MTN's only", async () => {
    const { voice } = make("telecel");
    await voice.ask("mashup");
    expect(last(voice)).toEqual({ kind: "ussd_not_on_network", purpose: "mashup", network: "telecel" });
  });

  it("MTN is unchanged", async () => {
    const { voice } = make("mtn");
    await voice.ask("Send 20 cedis to 020 123 4567");
    const m = last(voice);
    expect(m).toMatchObject({ kind: "ussd_confirm", handoff: { code: "*170#" } });
    expect(m && "handoff" in m ? m.handoff.network : "x").toBeUndefined();
  });
});

describe("bills through the network's own menu", () => {
  it("'pay ECG 50' is checked, then opens the Pay Bill menu with the bill and amount on the card", async () => {
    const answer: TextAnswer = { ok: true, draft: draft({ intent: "bill_payment", amount_minor: 5000, recipient: { type: "biller", biller_name: "ECG", customer_reference: "0123456789" } }) };
    const { voice } = make("mtn", answer);
    await voice.ask("pay ECG 50 cedis for meter 0123456789");
    // Checked first, like a send: nothing opens until yes.
    expect(last(voice)).toMatchObject({ kind: "ussd_confirm", handoff: { purpose: "bill", bill: { biller: "ECG", account: "0123456789", amount: 5000 } } });
    expect(voice.getState().ussd).toBeNull();
    expect(assistantText(last(voice)!, "en")).toMatch(/pay ECG bill, number 0123456789, GH₵50\.00/);
    await voice.ask("yes");
    expect(last(voice)).toMatchObject({ kind: "ussd", handoff: { code: "*170#", purpose: "bill", bill: { biller: "ECG", account: "0123456789", amount: 5000 } } });
    expect(assistantText(last(voice)!, "en")).toMatch(/MoMo Pay & Pay Bill.*Pay Bill.*ECG/);
    const telecel = make("telecel", answer);
    await telecel.voice.ask("pay ECG 50 cedis");
    await telecel.voice.confirmUssd();
    expect(last(telecel.voice)).toMatchObject({ kind: "ussd", handoff: { code: "*110#", purpose: "bill", network: "telecel" } });
    expect(assistantText(last(telecel.voice)!, "en")).toMatch(/Make Payments.*Pay Bill/);
  });
});

describe("cash with an agent", () => {
  it("withdraw: the safe steps for the person's network, nothing dialled by itself, no made-up menu", async () => {
    const answer: TextAnswer = { ok: true, draft: draft({ intent: "cash_out", amount_minor: 20000, recipient: null }) };
    const { voice } = make("mtn", answer);
    await voice.ask("withdraw 200 cedis");
    expect(last(voice)).toMatchObject({ kind: "ussd", handoff: { purpose: "cash_out", code: "*170#", cash: { amount: 20000 } } });
    expect(assistantText(last(voice)!, "en")).toMatch(/authorised MTN MoMo agent.*only the amount you asked for/);
    const telecel = make("telecel", answer);
    await telecel.voice.ask("withdraw 200 cedis");
    expect(assistantText(last(telecel.voice)!, "en")).toMatch(/Telecel Cash agent/);
  });
  it("deposit: no PIN needed to receive", async () => {
    const { voice } = make("at", { ok: true, draft: draft({ intent: "cash_in", amount_minor: 5000, recipient: { type: "self" } }) });
    await voice.ask("deposit 50 cedis");
    expect(last(voice)).toMatchObject({ kind: "ussd", handoff: { purpose: "cash_in", network: "at" } });
    expect(assistantText(last(voice)!, "en")).toMatch(/AT Money agent.*don't need your PIN/);
  });
});

describe("money reminders in the chat", () => {
  function withReminders() {
    const saved: Array<{ id: string; request: string; schedule: { kind: "daily" | "weekly" | "monthly"; day: number | null; hour: number; minute: number } }> = [];
    const backend = {
      async create(request: string, schedule: (typeof saved)[number]["schedule"]) {
        const reminder = { id: `r${saved.length + 1}`, request, schedule };
        saved.push(reminder);
        return { ok: true as const, reminder, alertsOn: false };
      },
      async list() {
        return [...saved];
      },
      async remove(id: string) {
        const i = saved.findIndex((r) => r.id === id);
        if (i >= 0) saved.splice(i, 1);
        return i >= 0;
      },
    };
    const voice = new VoiceSession({ delay: async () => {}, assistant: new Always({ ok: true, draft: draft() }), gateway: noAccounts, ussd: true, unavailable: ["bills", "cash", "rules", "bank"], reminders: backend });
    return { voice, saved };
  }
  it("sets one up, lists it, and stops it; nothing is sent", async () => {
    const { voice, saved } = withReminders();
    await voice.ask("Remind me to send Ama 50 cedis every Friday at 6pm");
    expect(last(voice)).toEqual({ kind: "reminder_set", request: "Send Ama 50 cedis", schedule: { kind: "weekly", day: 5, hour: 18, minute: 0 }, alertsOn: false });
    expect(assistantText(last(voice)!, "en")).toMatch(/Every Friday at 18:00, I'll remind you to: “Send Ama 50 cedis”.*Turn on alerts in Profile/);
    expect(voice.getState().ussd).toBeNull();
    await voice.ask("my reminders");
    expect(assistantText(last(voice)!, "en")).toMatch(/1\. “Send Ama 50 cedis”, every Friday at 18:00/);
    await voice.ask("stop reminder 1");
    expect(last(voice)).toEqual({ kind: "reminder_stopped", count: 1 });
    expect(saved).toHaveLength(0);
  });
});

describe("airtime and loans on each network", () => {
  it("Telecel airtime is *124# (owner-given); AT is *504#", async () => {
    const t = make("telecel");
    await t.voice.ask("check my airtime");
    expect(last(t.voice)).toMatchObject({ kind: "ussd", handoff: { code: "*124#", purpose: "airtime_balance", network: "telecel" } });
    const a = make("at");
    await a.voice.ask("check my airtime");
    expect(last(a.voice)).toMatchObject({ kind: "ussd", handoff: { code: "*504#" } });
  });
  it("loans: MTN's official path, AT's menu, none made up for Telecel", async () => {
    const m = make("mtn");
    await m.voice.ask("I need a loan");
    expect(assistantText(last(m.voice)!, "en")).toMatch(/Financial Services, then Loans.*QwikLoan/);
    const a = make("at");
    await a.voice.ask("borrow 100 cedis");
    expect(last(a.voice)).toMatchObject({ kind: "ussd", handoff: { code: "*110#", purpose: "loan" } });
    const t = make("telecel");
    await t.voice.ask("I need a loan");
    expect(last(t.voice)).toEqual({ kind: "ussd_not_on_network", purpose: "loan", network: "telecel" });
  });
});

describe("menu payments are kept in Activity", () => {
  it("a confirmed send is recorded once, and the person's answer is kept", async () => {
    const started: unknown[] = [];
    const finished: unknown[] = [];
    const backend = {
      async start(h: unknown) {
        started.push(h);
        return "mnu_1";
      },
      async finish(id: string, status: string, by: string) {
        finished.push([id, status, by]);
        return true;
      },
      async list() {
        return [];
      },
    };
    const voice = new VoiceSession({ delay: async () => {}, assistant: new Always({ ok: true, draft: draft() }), gateway: noAccounts, ussd: true, unavailable: ["bills", "cash", "rules", "bank"], menuActivity: backend });
    await voice.ask("Send 20 cedis to 020 123 4567");
    expect(started).toHaveLength(0); // only asked to confirm so far
    await voice.ask("yes");
    expect(started).toHaveLength(1);
    const h = voice.getState().ussd!;
    expect(voice.recordsMenu(h)).toBe(true);
    expect(await voice.reportMenu(h, "successful", "person")).toBe(true);
    expect(finished).toEqual([["mnu_1", "successful", "person"]]);
  });
  it("balances and browsing aren't recorded", async () => {
    const { recordFor } = await import("../activity/menu");
    expect(recordFor({ code: "*124#", purpose: "airtime_balance", send: null })).toBeNull();
    expect(recordFor({ code: "*170#", purpose: "send", send: { amount: pesewas(2000), national: "0201234567", reference: null } })).toMatchObject({ kind: "send", provider: "MTN MoMo", amount_minor: 2000, counterparty: "0201234567" });
  });
});

import { bundleChoice } from "./ussd";
import { guidedPlan } from "../native/bridge";
describe("naming a data bundle", () => {
  it("takes the size and kind the person said, in the forms the menu writes them", () => {
    expect(bundleChoice("buy 1GB data")).toEqual(["1GB", "1 GB"]);
    expect(bundleChoice("buy me 500 mb bundle")).toEqual(["500MB", "500 MB"]);
    expect(bundleChoice("1.5 gig weekly bundle")).toEqual(["1.5GB", "1.5 GB", "Weekly"]);
    expect(bundleChoice("buy data")).toEqual([]);
  });
  it("hands the named bundle to the phone to choose on the network's list", () => {
    const plan = guidedPlan({ code: "*138#", purpose: "data", send: null, choice: ["1GB", "1 GB"] });
    expect(plan?.menu).toEqual(["1GB", "1 GB"]);
    expect(plan?.say).toEqual(["1GB", "1 GB"]);
    expect(guidedPlan({ code: "*138#", purpose: "data", send: null })?.menu).toEqual([]);
  });
});

describe("buying airtime with MoMo", () => {
  it("chooses the airtime option by its words, then types the amount and number where asked", () => {
    const other = guidedPlan({ code: "*170#", purpose: "airtime", send: null, airtime: { amount: pesewas(500), national: "0241234567" } });
    expect(other).toEqual({ menu: [], number: "0241234567", amount: "5", reference: null, say: ["airtime", "airtime", "other"] });
    const own = guidedPlan({ code: "*170#", purpose: "airtime", send: null, airtime: { amount: pesewas(250), national: null } });
    expect(own).toMatchObject({ number: null, amount: "2.50", say: ["airtime", "airtime", "self"] });
  });
});
