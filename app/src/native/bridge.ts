/**
 * Inside the Voice Finance Android app (android/), the page gets window.VFNative: the phone's own
 * speech recognition and voices, and USSD dialing that a website can't do. On the web there is no
 * VFNative and none of this runs.
 *
 * installNative() gives the app's existing voice code the standard Web Speech API, backed by the
 * phone (Android's WebView has no speech recognition and no voices of its own).
 */
import type { UssdHandoff } from "../voice/ussd";

export type NativeApi = {
  status(): string;
  askUssd(id: string, code: string): void;
  runUssd(id: string, plan: string): void;
  dial(id: string, code: string): void;
  openMenuSettings(): void;
  listen(id: string, lang: string): void;
  stopListening(): void;
  voices(): string;
  speak(id: string, text: string, lang: string, voice: string, rate: number): void;
  stopSpeaking(): void;
  /** Newer apps only: search the phone's contacts for one name (answers with a "contacts" event). */
  findContacts?(id: string, name: string): void;
  /** Newer apps only: the phone's own click sound and a light buzz for a tap. */
  tap?(): void;
  /** 0.4.0 and later: photograph or pick a bill; its words come back in a "scan" event. */
  scanBill?(id: string): void;
  /** 0.3.8 and later: open Android's "Digital assistant app" setting. */
  openAssistantSettings?(): void;
  /** 0.4.7 and later, wallet linking from MoMo messages: "on" | "off" | "no_permission". */
  momoSmsStatus?(): string;
  /** Turn MoMo messages on (Android asks for SMS permission): answers with a "momo_sms_status" event. */
  momoSmsStart?(id: string): void;
  momoSmsStop?(): void;
  /** The page is ready: messages that came while the app was closed, then new ones, as "momo_sms" events. */
  momoSmsReady?(): void;
  /** The last 30 days (Android asks for READ_SMS): a "momo_sms_history" event. */
  momoHistory?(id: string): void;
  setOwnPhone?(e164: string): void;
  saveFile?(id: string, name: string, mime: string, text: string): void;
  simCards?(): string;
  useSim?(subscriptionId: number): boolean;
  simInfo?(): string;
  chooseSim?(id: string): void;
};

export type UssdStatus =
  | "starting"
  | "filling"
  | "pin"
  | "result"
  | "lost"
  | "ended"
  | "failed"
  | "no_permission"
  | "menus_off"
  | "opened"
  /** 0.3.7+ guided menus: the phone read the screen's options aloud and is listening for the person's choice. */
  | "choose"
  /** A step the person must do (a one-time code, a final Confirm/Cancel): nothing typed by the app. */
  | "handoff"
  /** MTN said no (limit, funds, wrong number...): nothing sent, never retried. */
  | "carrier_error"
  /** The session broke after the amount: money may have moved. Check My Approvals; never redialled. */
  | "pending_check_approvals"
  /** A flow the app never does (PIN change, profile upgrade, linking a bank). */
  | "blocked";

/** Extra facts from the phone: the attempt's clientTxnId, MTN's error code, the PIN screen's printed values. */
export type UssdDetail = Partial<Record<"clientTxnId" | "error" | "reason" | "name" | "amount" | "fee" | "tax" | "total", string>>;

type NativeEvent =
  | { type: "listen"; id: string; event: "partial" | "final" | "error" | "end"; text?: string; confidence?: number; error?: string }
  | { type: "tts"; id: string; event: "end"; error?: string }
  | { type: "voices" }
  | { type: "level"; level: number }
  | { type: "ussd"; id: string; status: UssdStatus; text: string | null; detail?: UssdDetail }
  | { type: "contacts"; id: string; status: "ok" | "no_permission"; matches?: { name: string; national: string }[] }
  | { type: "scan"; id: string; text: string | null; error: string | null }
  | { type: "momo_sms"; id: string; sender: string; body: string; at: number }
  | { type: "momo_sms_status"; id: string; status: "on" | "no_permission" }
  | { type: "sim"; id: string; label: string | null; sims?: number }
  | { type: "file_saved"; id: string; ok: boolean; name?: string }
  | { type: "momo_sms_history"; id: string; status: "ok" | "no_permission"; messages: MomoMessage[]; from_momo?: number; with_secret?: number; unlisted?: string[] };

/** A MoMo network's own transaction message, from the phone (only MoMo senders; never a PIN or code). */
export type MomoMessage = { sender: string; body: string; at: number };

type NativeWindow = { VFNative?: NativeApi; __vfNative?: { emit(json: string): void } };

const listeners = new Set<(e: NativeEvent) => void>();
let counter = 0;
const nextId = (prefix: string) => `${prefix}${Date.now().toString(36)}${(++counter).toString(36)}`;

export function nativeApi(w: unknown = typeof window === "undefined" ? undefined : window): NativeApi | null {
  return (w as NativeWindow | undefined)?.VFNative ?? null;
}

export const inNativeApp = () => nativeApi() !== null;

export function onNative(fn: (e: NativeEvent) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** What the phone allows: calls, microphone, and whether menu filling is turned on. */
export function nativeStatus(): { version: string; call: boolean; mic: boolean; menus: boolean } | null {
  const api = nativeApi();
  if (!api) return null;
  try {
    return JSON.parse(api.status());
  } catch {
    return null;
  }
}

/** The microphone level while listening (0 to 1), for the voice orb. */
export function onMicLevel(fn: (level: number) => void): () => void {
  return onNative((e) => {
    if (e.type === "level") fn(e.level);
  });
}

type Alternative = { transcript: string; confidence: number };
const results = (text: string, confidence: number, isFinal: boolean) => [Object.assign([{ transcript: text, confidence } as Alternative], { isFinal })];

/** Sets up the bridge and the Web Speech API on top of it. False (nothing done) outside the app. */
export function installNative(w: Window & typeof globalThis = window): boolean {
  const api = nativeApi(w);
  if (!api) return false;
  const nw = w as unknown as NativeWindow & Record<string, unknown>;
  nw.__vfNative = {
    emit(json: string) {
      let e: NativeEvent;
      try {
        e = JSON.parse(json);
      } catch {
        return;
      }
      for (const fn of [...listeners]) fn(e);
    },
  };

  class NativeRecognition {
    lang = "en-GH";
    interimResults = false;
    continuous = false;
    maxAlternatives = 1;
    onresult: ((e: { results: ReturnType<typeof results> }) => void) | null = null;
    onerror: ((e: { error: string }) => void) | null = null;
    onend: (() => void) | null = null;
    start(): void {
      const id = nextId("l");
      const off = onNative((e) => {
        if (e.type !== "listen" || e.id !== id) return;
        if (e.event === "partial" && this.interimResults && e.text) this.onresult?.({ results: results(e.text, 0, false) });
        else if (e.event === "final" && e.text) this.onresult?.({ results: results(e.text, e.confidence ?? 0, true) });
        else if (e.event === "error") this.onerror?.({ error: e.error ?? "audio-capture" });
        else if (e.event === "end") {
          off();
          this.onend?.();
        }
      });
      api!.listen(id, this.lang);
    }
    abort(): void {
      api!.stopListening();
    }
    stop(): void {
      api!.stopListening();
    }
  }

  class NativeUtterance {
    lang = "";
    voice: { name: string; lang: string } | null = null;
    rate = 1;
    pitch = 1;
    volume = 1;
    onend: (() => void) | null = null;
    onerror: (() => void) | null = null;
    constructor(public text: string) {}
  }

  const voiceListeners = new Set<() => void>();
  const synth = {
    speaking: false,
    pending: false,
    paused: false,
    onvoiceschanged: null as (() => void) | null,
    speak(u: NativeUtterance) {
      const id = nextId("s");
      synth.speaking = true;
      const off = onNative((e) => {
        if (e.type !== "tts" || e.id !== id) return;
        off();
        synth.speaking = false;
        // 0.3.7+: the phone has no voice for this language. Said once on screen (noPhoneVoice).
        if (e.error === "no_voice") {
          phoneVoiceMissing = true;
          for (const fn of [...missingListeners]) fn();
          u.onerror?.();
        }
        u.onend?.();
      });
      api.speak(id, u.text, u.lang || u.voice?.lang || "", u.voice?.name ?? "", u.rate || 1);
    },
    cancel() {
      synth.speaking = false;
      api.stopSpeaking();
    },
    pause() {},
    resume() {},
    getVoices(): Array<{ name: string; lang: string }> {
      try {
        return JSON.parse(api.voices());
      } catch {
        return [];
      }
    },
    addEventListener(type: string, fn: () => void) {
      if (type === "voiceschanged") voiceListeners.add(fn);
    },
    removeEventListener(type: string, fn: () => void) {
      if (type === "voiceschanged") voiceListeners.delete(fn);
    },
  };
  onNative((e) => {
    if (e.type !== "voices") return;
    synth.onvoiceschanged?.();
    for (const fn of [...voiceListeners]) fn();
  });

  const define = (name: string, value: unknown) => Object.defineProperty(w, name, { value, configurable: true, writable: true });
  define("SpeechRecognition", NativeRecognition);
  define("webkitSpeechRecognition", NativeRecognition);
  define("SpeechSynthesisUtterance", NativeUtterance);
  define("speechSynthesis", synth);
  return true;
}

/** MTN's menu words for each job. Chosen by words, never by number: an unknown menu stops. */
export const MTN_MENUS = {
  send: ["Transfer Money", "MoMo User"],
  balance: ["My Wallet", "Check Balance"],
} as const;

/** Amount as typed into MTN's menu: "5" or "5.50" cedis. */
/** The app version is at least major.minor.patch. */
const atLeast = (version: string | undefined, want: [number, number, number]) => {
  const v = (version ?? "0").split(".").map((x) => Number.parseInt(x, 10) || 0);
  for (let i = 0; i < 3; i++) if ((v[i] ?? 0) !== want[i]) return (v[i] ?? 0) > want[i]!;
  return true;
};
/** Guided menus (the phone reads options aloud and listens) arrived in Android 0.3.7. */
export const canGuide = () => atLeast(nativeStatus()?.version, [0, 3, 7]);

/**
 * The guided plan for a hand-off the phone doesn't fill in by MTN's declared flows: Telecel, AT,
 * banks, and MTN's other menus. Only option words the network publishes are given; for every
 * other screen the person says their choice. Null: not guided (MTN send, balance, *124#, or cash).
 */
export function guidedPlan(handoff: UssdHandoff): { menu: string[]; number: string | null; amount: string | null; reference: string | null; say?: string[] } | null {
  if (handoff.purpose === "cash_out" || handoff.purpose === "cash_in") return null;
  // A bundle the person named: the phone picks the option that starts with it on the network's own
  // list ("1GB …"), with no reading out. `say` is their words, for phones that match more loosely.
  // Airtime with MoMo: the airtime option chosen by its words on the live menu ("Airtime & Bundles",
  // then "Airtime"), then "Self" or another number; the amount and number typed where asked.
  if (handoff.purpose === "airtime" && handoff.airtime) {
    const a = handoff.airtime;
    return { menu: [], number: a.national, amount: cedisForMenu(a.amount), reference: null, say: ["airtime", "airtime", a.national ? "other" : "self"] };
  }
  if (handoff.purpose === "data" && handoff.choice?.length) return { menu: handoff.choice, number: null, amount: null, reference: null, say: handoff.choice };
  const net = handoff.network ?? "mtn";
  const send = handoff.purpose === "send" ? handoff.send : null;
  if (handoff.bank) return { menu: [], number: null, amount: null, reference: null };
  if (net === "mtn") {
    if (handoff.purpose === "send" || handoff.purpose === "balance" || handoff.purpose === "airtime_balance") return null;
    // MoMo Pay (a merchant ID read from a receipt): the same menu, then the MoMo Pay option by its words.
    if (handoff.purpose === "bill" && handoff.bill?.biller === "MoMo Pay") return { menu: ["MoMo Pay & Pay Bill"], number: null, amount: handoff.bill.amount === null ? null : cedisForMenu(handoff.bill.amount), reference: null, say: ["momo pay", "momopay"] };
    if (handoff.purpose === "bill") return { menu: ["MoMo Pay & Pay Bill", "Pay Bill"], number: null, amount: null, reference: null };
    if (handoff.purpose === "loan") return { menu: ["Financial Services", "Loans"], number: null, amount: null, reference: null };
    return { menu: [], number: null, amount: null, reference: null };
  }
  const fields = { number: send?.national ?? null, amount: send ? cedisForMenu(send.amount) : null, reference: send ? send.reference || "Payment" : null };
  if (net === "telecel" && handoff.purpose === "send") return { menu: ["Send Money", "Telecel Cash User"], ...fields };
  if (net === "telecel" && handoff.purpose === "bill") return { menu: ["Make Payments", "Pay Bill"], ...fields };
  return { menu: [], ...fields };
}

export function cedisForMenu(pesewas: number): string {
  return pesewas % 100 === 0 ? String(pesewas / 100) : (pesewas / 100).toFixed(2);
}

export type UssdUpdate = { status: UssdStatus; text: string | null; detail?: UssdDetail };

/** The words the phone shows on its live card over MTN's screens (and says, when speak is on). */
export type UssdCardWords = {
  title: string;
  working: string;
  chose: string;
  number: string;
  amount: string;
  reference: string;
  pinBefore: string;
  pinAfter: string;
  result: string;
  lost: string;
  failed: string;
  pendingCheck: string;
  handoff: string;
  close: string;
  /** 0.3.7+ guided menus (optional): said before reading options, on a miss, when it can't type it, and for a question. */
  choose?: string;
  /** 0.4.1+: the only words said before listening on a guided step (options stay on the card). */
  chooseShort?: string;
  again?: string;
  tapIt?: string;
  answer?: string;
};

export type UssdRunOptions = {
  words: UssdCardWords;
  /** Say each step aloud with the phone's voice (English: the phone has no Twi voice). */
  speak: boolean;
  /** Read MTN's answer aloud (off when the person hides balances). */
  speakResult: boolean;
};

const FINAL: UssdStatus[] = ["result", "lost", "ended", "failed", "no_permission", "opened", "handoff", "carrier_error", "pending_check_approvals", "blocked"];

/**
 * Does a USSD hand-off with the phone: *124# is asked in the background and MTN's answer comes
 * back; a send or balance goes through *170# up to the PIN (menu filling on), or opens it for the
 * person (menu filling off); other menus just open.
 */
export function runNativeUssd(
  handoff: UssdHandoff,
  options: UssdRunOptions,
  onUpdate: (u: UssdUpdate) => void,
): boolean {
  const api = nativeApi();
  if (!api) return false;
  const id = nextId("u");
  const plan = (fields: Record<string, unknown>) =>
    JSON.stringify({ ...fields, words: options.words, speak: options.speak, speakResult: options.speakResult });
  let fellBack = false;
  const off = onNative((e) => {
    if (e.type !== "ussd" || e.id !== id) return;
    if (e.status === "failed" && handoff.purpose === "airtime_balance" && !fellBack) {
      // Some phones can't ask *124# in the background: open it and read MTN's screen instead.
      fellBack = true;
      api.runUssd(id, plan({ code: handoff.code, menu: [], number: null, amount: null, reference: null, readOnly: true }));
      return;
    }
    if (e.status === "menus_off") {
      // Menu filling is off: open the code for the person to do it themselves.
      api.dial(id, handoff.code);
      onUpdate({ status: "menus_off", text: null });
      return;
    }
    const ownMenu = (handoff.network !== undefined && handoff.network !== "mtn") || handoff.bank !== undefined;
    if (e.status === "opened" && !ownMenu && handoff.purpose !== "momo" && handoff.purpose !== "data" && handoff.purpose !== "mashup") {
      off(); // after menus_off: keep showing how to turn it on
      return;
    }
    onUpdate(e.detail ? { status: e.status, text: e.text, detail: e.detail } : { status: e.status, text: e.text });
    if (FINAL.includes(e.status)) off();
  });
  onUpdate({ status: "starting", text: null });
  const guided = guidedPlan(handoff);
  if (guided && canGuide()) {
    // 0.3.7+: the phone goes through the menu, choosing published options by their words; anywhere
    // else it reads the options aloud and types the one the person says. It stops at the PIN.
    api.runUssd(id, plan({ code: handoff.code, ...guided, guided: true }));
  } else if (guided) {
    // An older app: it only dials, and the person goes through the menu.
    api.dial(id, handoff.code);
  } else if (handoff.purpose === "airtime_balance") {
    api.askUssd(id, handoff.code);
  } else if (handoff.purpose === "send" || handoff.purpose === "balance") {
    const send = handoff.purpose === "send" ? handoff.send : null;
    api.runUssd(
      id,
      plan({
        code: handoff.code,
        menu: MTN_MENUS[handoff.purpose],
        number: send?.national ?? null,
        amount: send ? cedisForMenu(send.amount) : null,
        // MTN asks for a reference on every transfer: the person's note, else "Payment".
        reference: send ? send.reference || "Payment" : null,
        // A send runs the declared flow (android flow/MtnFlowRegistry): menus by their words,
        // pages followed, MTN's errors told apart. The network is MTN's own unless the person
        // chose another; it is never guessed from the number.
        ...(send
          ? { flow: { flow: "SEND_MOMO_ON_NET", phone: send.national, amountPesewas: String(send.amount), reference: send.reference || "Payment" } }
          : {}),
      }),
    );
  } else {
    api.dial(id, handoff.code);
  }
  return true;
}

/**
 * The phone's contacts for one name, searched on the phone (the Android app). Only the matches
 * come back, never the whole list. "unavailable": not in the app, an older app without this, or
 * no answer within 20 seconds (the person may be looking at the permission prompt).
 */
export function findPhoneContacts(name: string, timeoutMs = 20_000): Promise<{ status: "ok" | "no_permission" | "unavailable"; matches: { name: string; national: string }[] }> {
  const api = nativeApi();
  if (!api?.findContacts) return Promise.resolve({ status: "unavailable", matches: [] });
  const id = nextId("c");
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      off();
      resolve({ status: "unavailable", matches: [] });
    }, timeoutMs);
    const off = onNative((e) => {
      if (e.type !== "contacts" || e.id !== id) return;
      clearTimeout(timer);
      off();
      const matches = Array.isArray(e.matches) ? e.matches.filter((m) => typeof m?.name === "string" && typeof m?.national === "string") : [];
      resolve({ status: e.status === "no_permission" ? "no_permission" : "ok", matches });
    });
    try {
      api.findContacts!(id, name);
    } catch {
      clearTimeout(timer);
      off();
      resolve({ status: "unavailable", matches: [] });
    }
  });
}

/** Whether this app can search the phone's contacts. */
export const canFindPhoneContacts = () => typeof nativeApi()?.findContacts === "function";

let phoneVoiceMissing = false;
const missingListeners = new Set<() => void>();
/** The Android app said the phone has no text-to-speech voice for a reply's language. */
export const noPhoneVoice = () => phoneVoiceMissing;
export function onNoPhoneVoice(fn: () => void): () => void {
  missingListeners.add(fn);
  return () => missingListeners.delete(fn);
}

/** 0.3.8 and later: Voice Finance can be the phone's assistant (hold the power button). */
export const canBeAssistant = () => typeof nativeApi()?.openAssistantSettings === "function";
export const openAssistantSettings = () => nativeApi()?.openAssistantSettings?.();

/** 0.4.0 and later: the phone can read a bill from a photo (on the phone; only the words come back). */
export const canScanBill = () => typeof nativeApi()?.scanBill === "function";

let scans = 0;
/** Photograph or pick a bill and get its words. Never the photo itself. */
export function scanBillPhoto(): Promise<{ ok: true; text: string } | { ok: false; error: "cancelled" | "unreadable" | "unavailable" }> {
  const api = nativeApi();
  if (!api?.scanBill) return Promise.resolve({ ok: false, error: "unavailable" });
  const id = `b${++scans}`;
  return new Promise((resolve) => {
    const off = onNative((e) => {
      if (e.type !== "scan" || e.id !== id) return;
      off();
      if (typeof e.text === "string" && e.text.trim()) resolve({ ok: true, text: e.text });
      else resolve({ ok: false, error: e.error === "cancelled" ? "cancelled" : e.error === "unavailable" ? "unavailable" : "unreadable" });
    });
    try {
      api.scanBill!(id);
    } catch {
      off();
      resolve({ ok: false, error: "unavailable" });
    }
  });
}

// ---- Wallet linking from MoMo messages (Android 0.4.7+) ----
// The phone passes on only messages from MoMo senders, never one that mentions a PIN or a code,
// and only after the person turns it on here. Reading the fields is the app's job (labelled only).

/** Whether this app can read MoMo messages. */
export const canReadMomoSms = () => typeof nativeApi()?.momoSmsStart === "function";

export function momoSmsStatus(): "on" | "off" | "no_permission" | "unavailable" {
  const status = nativeApi()?.momoSmsStatus?.();
  return status === "on" || status === "off" || status === "no_permission" ? status : "unavailable";
}

/** Turn it on: Android asks for SMS permission. Answers "unavailable" with no answer in 60 s. */
export function startMomoSms(timeoutMs = 60_000): Promise<"on" | "no_permission" | "unavailable"> {
  const api = nativeApi();
  if (!api?.momoSmsStart) return Promise.resolve("unavailable");
  const id = nextId("m");
  return new Promise((resolve) => {
    const timer = setTimeout(() => (off(), resolve("unavailable")), timeoutMs);
    const off = onNative((e) => {
      if (e.type !== "momo_sms_status" || e.id !== id) return;
      clearTimeout(timer);
      off();
      resolve(e.status === "on" ? "on" : "no_permission");
    });
    api.momoSmsStart!(id);
  });
}

export function stopMomoSms(): void {
  nativeApi()?.momoSmsStop?.();
}

/** New MoMo messages (and, once, those that came while the app was closed). Returns "stop listening". */
export function onMomoSms(fn: (m: MomoMessage & { id: string }) => void): () => void {
  const off = onNative((e) => {
    if (e.type !== "momo_sms" || typeof e.body !== "string" || typeof e.sender !== "string") return;
    fn({ id: e.id, sender: e.sender, body: e.body, at: Number(e.at) });
  });
  nativeApi()?.momoSmsReady?.();
  return off;
}

/** The last 30 days of MoMo messages (Android asks for permission to read them first). */
/** What the phone found: messages from MoMo senders, those dropped for a code, and (names only) unlisted senders whose texts look like MoMo. */
export type MomoHistory = { status: "ok" | "no_permission" | "unavailable"; messages: MomoMessage[]; fromMomo?: number; withSecret?: number; unlisted?: string[] };

export function momoSmsHistory(timeoutMs = 60_000): Promise<MomoHistory> {
  const api = nativeApi();
  if (!api?.momoHistory) return Promise.resolve({ status: "unavailable", messages: [] });
  const id = nextId("h");
  return new Promise((resolve) => {
    const timer = setTimeout(() => (off(), resolve({ status: "unavailable", messages: [] })), timeoutMs);
    const off = onNative((e) => {
      if (e.type !== "momo_sms_history" || e.id !== id) return;
      clearTimeout(timer);
      off();
      const messages = Array.isArray(e.messages)
        ? e.messages.filter((m) => typeof m?.sender === "string" && typeof m?.body === "string").map((m) => ({ sender: m.sender, body: m.body, at: Number(m.at) }))
        : [];
      const count = (n: unknown) => (typeof n === "number" && Number.isFinite(n) && n >= 0 ? Math.floor(n) : undefined);
      const unlisted = Array.isArray(e.unlisted) ? e.unlisted.filter((x): x is string => typeof x === "string").map((x) => x.slice(0, 20)).slice(0, 3) : undefined;
      const fromMomo = count(e.from_momo);
      const withSecret = count(e.with_secret);
      resolve({ status: e.status === "no_permission" ? "no_permission" : "ok", messages, ...(fromMomo !== undefined ? { fromMomo } : {}), ...(withSecret !== undefined ? { withSecret } : {}), ...(unlisted ? { unlisted } : {}) });
    });
    api.momoHistory!(id);
  });
}

// ---- Two-SIM phones: the MoMo SIM ----

/** Tells the Android app the signed-in number, so on a two-SIM phone it uses the SIM with that number. */
export function setOwnPhone(e164: string): void {
  nativeApi()?.setOwnPhone?.(e164);
}

/** How many SIMs the app can see, and the one used for MoMo; null outside the Android app. */
export function simInfo(): { sims: number; saved: string | null } | null {
  const raw = nativeApi()?.simInfo?.();
  if (typeof raw !== "string") return null;
  try {
    const v = JSON.parse(raw) as { sims?: unknown; saved?: unknown };
    return { sims: typeof v.sims === "number" ? v.sims : 0, saved: typeof v.saved === "string" ? v.saved.slice(0, 60) : null };
  } catch {
    return null;
  }
}

/** Asks (on the phone) which SIM is the MoMo line. Answers the chosen label, or null. */
export function chooseSim(timeoutMs = 120_000): Promise<{ label: string | null; sims: number } | null> {
  const api = nativeApi();
  if (!api?.chooseSim) return Promise.resolve(null);
  const id = nextId("s");
  return new Promise((resolve) => {
    const timer = setTimeout(() => (off(), resolve(null)), timeoutMs);
    const off = onNative((e) => {
      if (e.type !== "sim" || e.id !== id) return;
      clearTimeout(timer);
      off();
      resolve({ label: typeof e.label === "string" ? e.label.slice(0, 60) : null, sims: typeof e.sims === "number" ? e.sims : 0 });
    });
    api.chooseSim!(id);
  });
}

// ---- Saving a file (statements, receipts) ----

/**
 * Saves a text file: in the Android app into the phone's Downloads folder (a download link does
 * nothing there), elsewhere as an ordinary browser download. Answers true when saved.
 */
export function saveTextFile(name: string, mime: "text/csv" | "text/plain", text: string, timeoutMs = 30_000): Promise<boolean> {
  const api = nativeApi();
  if (api?.saveFile) {
    const id = nextId("f");
    return new Promise((resolve) => {
      const timer = setTimeout(() => (off(), resolve(false)), timeoutMs);
      const off = onNative((e) => {
        if (e.type !== "file_saved" || e.id !== id) return;
        clearTimeout(timer);
        off();
        resolve(e.ok === true);
      });
      api.saveFile!(id, name, mime, text);
    });
  }
  const url = URL.createObjectURL(new Blob([text], { type: `${mime};charset=utf-8` }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
  return Promise.resolve(true);
}

// ---- SIM cards (0.4.8 and later) ----

export type SimCard = { slot: number; subscriptionId: number; carrierName: string; mccmnc: string; number: string; isDefaultVoice: boolean };

/** The phone's active SIMs, so the page can work out each one's network. [] outside the app or without permission. */
export function simCards(): SimCard[] {
  try {
    const raw = nativeApi()?.simCards?.();
    const list: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list)) return [];
    return list.filter(
      (c): c is SimCard =>
        typeof c === "object" && c !== null && typeof c.slot === "number" && typeof c.subscriptionId === "number" && typeof c.carrierName === "string" && typeof c.mccmnc === "string",
    ).map((c) => ({ ...c, number: typeof c.number === "string" ? c.number : "", isDefaultVoice: c.isDefaultVoice === true }));
  } catch {
    return [];
  }
}

/** Dials MoMo on this SIM from now on (a subscriptionId from simCards()); false outside the app. */
export function useSim(subscriptionId: number): boolean {
  try {
    return nativeApi()?.useSim?.(subscriptionId) === true;
  } catch {
    return false;
  }
}
