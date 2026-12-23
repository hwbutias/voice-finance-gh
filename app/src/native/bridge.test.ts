/** The Android app bridge: Web Speech on top of the phone, and USSD hand-offs, with a stand-in phone. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { canFindPhoneContacts, canReadMomoSms, momoSmsHistory, momoSmsStatus, onMomoSms, startMomoSms, stopMomoSms, cedisForMenu, findPhoneContacts, installNative, runNativeUssd, type NativeApi, type UssdUpdate } from "./bridge";
import type { UssdHandoff } from "../voice/ussd";
import { pesewas } from "../../../src/money.js";

type Call = [string, ...unknown[]];

function fakePhone(version = "0.1.0") {
  const calls: Call[] = [];
  const api: NativeApi = {
    status: () => JSON.stringify({ version, call: true, mic: true, menus: true }),
    askUssd: (id, code) => void calls.push(["askUssd", id, code]),
    runUssd: (id, plan) => void calls.push(["runUssd", id, JSON.parse(plan)]),
    dial: (id, code) => void calls.push(["dial", id, code]),
    openMenuSettings: () => void calls.push(["openMenuSettings"]),
    listen: (id, lang) => void calls.push(["listen", id, lang]),
    stopListening: () => void calls.push(["stopListening"]),
    voices: () => JSON.stringify([{ name: "en-gb-x-gba-local", lang: "en-GB" }]),
    speak: (id, text, lang, voice, rate) => void calls.push(["speak", id, text, lang, voice, rate]),
    stopSpeaking: () => void calls.push(["stopSpeaking"]),
  };
  const w = { VFNative: api } as Record<string, any>;
  vi.stubGlobal("window", w);
  installNative(w as unknown as Window & typeof globalThis);
  const emit = (e: object) => w.__vfNative.emit(JSON.stringify(e));
  return { w, calls, emit };
}

afterEach(() => vi.unstubAllGlobals());

const send: UssdHandoff = { code: "*170#", purpose: "send", send: { amount: pesewas(550), national: "0551234567", reference: "Transport" } };

describe("Web Speech on the phone", () => {
  it("listening goes through the phone and gives results like a browser", () => {
    const { w, calls, emit } = fakePhone();
    const r = new w.SpeechRecognition();
    r.lang = "en-GH";
    r.interimResults = true;
    const seen: string[] = [];
    r.onresult = (e: any) => seen.push(`${e.results[0][0].transcript}|${e.results[0].isFinal}`);
    r.onend = () => seen.push("end");
    r.start();
    const [, id, lang] = calls[0]!;
    expect(lang).toBe("en-GH");
    emit({ type: "listen", id, event: "partial", text: "send five" });
    emit({ type: "listen", id, event: "final", text: "send five cedis", confidence: 0.9 });
    emit({ type: "listen", id, event: "end" });
    emit({ type: "listen", id, event: "end" });
    expect(seen).toEqual(["send five|false", "send five cedis|true", "end"]);
  });

  it("reports the phone's errors by their Web Speech names", () => {
    const { w, calls, emit } = fakePhone();
    const r = new w.webkitSpeechRecognition();
    const errors: string[] = [];
    r.onerror = (e: any) => errors.push(e.error);
    r.start();
    emit({ type: "listen", id: calls[0]![1], event: "error", error: "not-allowed" });
    expect(errors).toEqual(["not-allowed"]);
    r.abort();
    expect(calls.at(-1)).toEqual(["stopListening"]);
  });

  it("speaks with the phone's voices and says when it's done", () => {
    const { w, calls, emit } = fakePhone();
    expect(w.speechSynthesis.getVoices()).toEqual([{ name: "en-gb-x-gba-local", lang: "en-GB" }]);
    const u = new w.SpeechSynthesisUtterance("Hello");
    u.voice = w.speechSynthesis.getVoices()[0];
    u.rate = 0.95;
    let ended = 0;
    u.onend = () => ended++;
    w.speechSynthesis.speak(u);
    const [, id, text, lang, voice, rate] = calls[0]!;
    expect([text, lang, voice, rate]).toEqual(["Hello", "en-GB", "en-gb-x-gba-local", 0.95]);
    emit({ type: "tts", id, event: "end" });
    emit({ type: "tts", id, event: "end" });
    expect(ended).toBe(1);
  });

  it("tells the app when the phone's voices are ready", () => {
    const { w, emit } = fakePhone();
    const fn = vi.fn();
    w.speechSynthesis.addEventListener("voiceschanged", fn);
    emit({ type: "voices" });
    expect(fn).toHaveBeenCalledOnce();
  });

  it("does nothing outside the app", () => {
    const w = {} as Window & typeof globalThis;
    expect(installNative(w)).toBe(false);
    expect("speechSynthesis" in w).toBe(false);
  });
});

describe("USSD through the phone", () => {
  const words = {
    title: "Voice Finance",
    working: "Going through MTN's menu…",
    chose: "Chose: {x}",
    number: "Typed the number",
    amount: "Typed the amount",
    reference: "Typed the reference",
    pinBefore: "MTN shows:",
    pinAfter: "If that's right, enter your PIN.",
    result: "MTN says:",
    lost: "Carry on",
    failed: "MTN said no.",
    pendingCheck: "Check My Approvals.",
    handoff: "Your step.",
    close: "Close",
  };
  const options = { words, speak: true, speakResult: false };

  it("asks *124# in the background and passes MTN's answer on", () => {
    const { calls, emit } = fakePhone();
    const updates: UssdUpdate[] = [];
    runNativeUssd({ code: "*124#", purpose: "airtime_balance", send: null }, options, (u) => updates.push(u));
    expect(calls[0]!.slice(0, 1).concat(calls[0]!.slice(2))).toEqual(["askUssd", "*124#"]);
    emit({ type: "ussd", id: calls[0]![1], status: "result", text: "Your balance is GHS 3.20" });
    expect(updates).toEqual([
      { status: "starting", text: null },
      { status: "result", text: "Your balance is GHS 3.20" },
    ]);
  });

  it("opens *124# and reads MTN's screen when the phone can't ask it in the background", () => {
    const { calls, emit } = fakePhone();
    const updates: UssdUpdate[] = [];
    runNativeUssd({ code: "*124#", purpose: "airtime_balance", send: null }, options, (u) => updates.push(u));
    const id = calls[0]![1];
    emit({ type: "ussd", id, status: "failed", text: null });
    expect(calls[1]![0]).toBe("runUssd");
    expect(calls[1]![1]).toBe(id);
    expect(calls[1]![2]).toMatchObject({ code: "*124#", menu: [], readOnly: true, words });
    emit({ type: "ussd", id, status: "result", text: "Main balance GHS 3.20" });
    expect(updates.map((u) => u.status)).toEqual(["starting", "result"]);
  });

  it("fills in *170# by MTN's menu words, the number, amount and reference, and stops at the PIN", () => {
    const { calls, emit } = fakePhone();
    const updates: UssdUpdate[] = [];
    runNativeUssd(send, options, (u) => updates.push(u));
    const [method, id, plan] = calls[0]!;
    expect(method).toBe("runUssd");
    expect(plan).toEqual({
      code: "*170#",
      menu: ["Transfer Money", "MoMo User"],
      number: "0551234567",
      amount: "5.50",
      reference: "Transport",
      words,
      speak: true,
      speakResult: false,
      flow: { flow: "SEND_MOMO_ON_NET", phone: "0551234567", amountPesewas: "550", reference: "Transport" },
    });
    emit({ type: "ussd", id, status: "pin", text: "Send GHS5.50 to KOFI. Enter PIN" });
    expect(updates.at(-1)).toEqual({ status: "pin", text: "Send GHS5.50 to KOFI. Enter PIN" });
    expect(Object.keys(plan as object)).not.toContain("pin");
  });

  it("passes MTN's outcome and details on, and stops listening for that run after it", () => {
    const { calls, emit } = fakePhone();
    const updates: UssdUpdate[] = [];
    runNativeUssd(send, options, (u) => updates.push(u));
    const id = calls[0]![1];
    emit({ type: "ussd", id, status: "pending_check_approvals", text: "Connection problem or invalid MMI code", detail: { clientTxnId: "vf-1", error: "connection_or_invalid_mmi" } });
    emit({ type: "ussd", id, status: "result", text: "late" });
    expect(updates.slice(1)).toEqual([
      { status: "pending_check_approvals", text: "Connection problem or invalid MMI code", detail: { clientTxnId: "vf-1", error: "connection_or_invalid_mmi" } },
    ]);
  });

  it("checks the balance through My Wallet, with nothing to type", () => {
    const { calls } = fakePhone();
    runNativeUssd({ code: "*170#", purpose: "balance", send: null }, options, () => {});
    expect(calls[0]![2]).toMatchObject({ menu: ["My Wallet", "Check Balance"], number: null, amount: null, reference: null });
  });

  it("with menu filling off, opens the code for the person and says how to turn it on", () => {
    const { calls, emit } = fakePhone();
    const updates: UssdUpdate[] = [];
    runNativeUssd(send, options, (u) => updates.push(u));
    const id = calls[0]![1];
    emit({ type: "ussd", id, status: "menus_off", text: null });
    expect(calls[1]).toEqual(["dial", id, "*170#"]);
    emit({ type: "ussd", id, status: "opened", text: null });
    expect(updates.map((u) => u.status)).toEqual(["starting", "menus_off"]);
  });

  it("just opens menus it can't fill (*138#, *567#)", () => {
    const { calls } = fakePhone();
    runNativeUssd({ code: "*138#", purpose: "data", send: null }, options, () => {});
    expect(calls[0]![0]).toBe("dial");
  });

  it("0.3.7+: Telecel, AT, banks and MTN's other menus are guided, with only published option words", () => {
    const { calls } = fakePhone("0.3.7");
    const telecel: UssdHandoff = { code: "*110#", purpose: "send", network: "telecel", send: { amount: pesewas(2000), national: "0201234567", reference: null } };
    runNativeUssd(telecel, options, () => {});
    expect(calls[0]![0]).toBe("runUssd");
    expect(calls[0]![2]).toMatchObject({ code: "*110#", menu: ["Send Money", "Telecel Cash User"], number: "0201234567", amount: "20", reference: "Payment", guided: true });
    runNativeUssd({ code: "*110#", purpose: "send", network: "at", send: { amount: pesewas(500), national: "0271234567", reference: "Food" } }, options, () => {});
    expect(calls[1]![2]).toMatchObject({ menu: [], number: "0271234567", amount: "5", guided: true });
    runNativeUssd({ code: "*170#", purpose: "loan", send: null }, options, () => {});
    expect(calls[2]![2]).toMatchObject({ menu: ["Financial Services", "Loans"], guided: true });
    runNativeUssd({ code: "*422#", purpose: "bank_send", send: null, bank: { id: "gcb", name: "GCB Bank", source: "official", transfer: null } }, options, () => {});
    expect(calls[3]![2]).toMatchObject({ code: "*422#", menu: [], guided: true });
    // MTN's own declared send flow is unchanged (not guided).
    runNativeUssd(send, options, () => {});
    expect(calls[4]![2]).not.toHaveProperty("guided");
  });

  it("older apps just dial those menus", () => {
    const { calls } = fakePhone("0.3.6");
    runNativeUssd({ code: "*110#", purpose: "send", network: "telecel", send: { amount: pesewas(2000), national: "0201234567", reference: null } }, options, () => {});
    expect(calls[0]![0]).toBe("dial");
  });

  it("is not used on the web", () => {
    vi.stubGlobal("window", {});
    expect(runNativeUssd(send, options, () => {})).toBe(false);
  });

  it("writes amounts the way MTN's menu takes them", () => {
    expect(cedisForMenu(500)).toBe("5");
    expect(cedisForMenu(550)).toBe("5.50");
    expect(cedisForMenu(1)).toBe("0.01");
  });
});

describe("the phone's contacts", () => {
  it("asks the phone for one name and returns only its matches", async () => {
    const { w, calls, emit } = fakePhone();
    w.VFNative.findContacts = (id: string, name: string) => void calls.push(["findContacts", id, name]);
    expect(canFindPhoneContacts()).toBe(true);
    const found = findPhoneContacts("Ama");
    const [, id, name] = calls.find((c) => c[0] === "findContacts")!;
    expect(name).toBe("Ama");
    emit({ type: "contacts", id: "someone-else", status: "ok", matches: [{ name: "X", national: "0244001250" }] });
    emit({ type: "contacts", id, status: "ok", matches: [{ name: "Ama Mensah", national: "0558800487" }, { bad: true }] });
    expect(await found).toEqual({ status: "ok", matches: [{ name: "Ama Mensah", national: "0558800487" }] });
  });

  it("access refused on the phone", async () => {
    const { w, calls, emit } = fakePhone();
    w.VFNative.findContacts = (id: string) => void calls.push(["findContacts", id]);
    const found = findPhoneContacts("Ama");
    emit({ type: "contacts", id: calls.find((c) => c[0] === "findContacts")![1], status: "no_permission" });
    expect(await found).toEqual({ status: "no_permission", matches: [] });
  });

  it("an older app without contact search, or no answer: unavailable, never a hang", async () => {
    fakePhone();
    expect(canFindPhoneContacts()).toBe(false);
    expect(await findPhoneContacts("Ama")).toEqual({ status: "unavailable", matches: [] });
    const { w } = fakePhone();
    w.VFNative.findContacts = () => {};
    expect(await findPhoneContacts("Ama", 20)).toEqual({ status: "unavailable", matches: [] });
  });
});

describe("MoMo messages (wallet linking)", () => {
  it("turned on in the app; new messages, and the last 30 days on request", async () => {
    const { w, calls, emit } = fakePhone();
    w.VFNative.momoSmsStatus = () => "off";
    w.VFNative.momoSmsStart = (id: string) => void calls.push(["momoSmsStart", id]);
    w.VFNative.momoSmsReady = () => void calls.push(["momoSmsReady"]);
    w.VFNative.momoSmsStop = () => void calls.push(["momoSmsStop"]);
    w.VFNative.momoHistory = (id: string) => void calls.push(["momoHistory", id]);
    expect(canReadMomoSms()).toBe(true);
    expect(momoSmsStatus()).toBe("off");

    const on = startMomoSms();
    emit({ type: "momo_sms_status", id: calls.find((c) => c[0] === "momoSmsStart")![1], status: "on" });
    expect(await on).toBe("on");

    const got: unknown[] = [];
    const off = onMomoSms((m) => got.push(m));
    expect(calls.some((c) => c[0] === "momoSmsReady")).toBe(true);
    emit({ type: "momo_sms", id: "momo1", sender: "MobileMoney", body: "Payment made for GHS 20.00", at: 1766480000000 });
    expect(got).toEqual([{ id: "momo1", sender: "MobileMoney", body: "Payment made for GHS 20.00", at: 1766480000000 }]);
    off();

    const history = momoSmsHistory();
    emit({ type: "momo_sms_history", id: calls.find((c) => c[0] === "momoHistory")![1], status: "ok", messages: [{ sender: "MobileMoney", body: "Cash In GHS 50.00", at: 1 }, { bad: true }] });
    expect(await history).toEqual({ status: "ok", messages: [{ sender: "MobileMoney", body: "Cash In GHS 50.00", at: 1 }] });

    stopMomoSms();
    expect(calls.some((c) => c[0] === "momoSmsStop")).toBe(true);
  });

  it("permission refused, or an older app: never a hang", async () => {
    const { w, calls, emit } = fakePhone();
    w.VFNative.momoSmsStart = (id: string) => void calls.push(["momoSmsStart", id]);
    const on = startMomoSms();
    emit({ type: "momo_sms_status", id: calls.find((c) => c[0] === "momoSmsStart")![1], status: "no_permission" });
    expect(await on).toBe("no_permission");
    fakePhone();
    expect(canReadMomoSms()).toBe(false);
    expect(momoSmsStatus()).toBe("unavailable");
    expect(await startMomoSms()).toBe("unavailable");
    expect(await momoSmsHistory()).toEqual({ status: "unavailable", messages: [] });
  });
});
