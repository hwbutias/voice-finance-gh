import { LIVE } from "../../live";
import { LinkMomo } from "./LinkMomo";
import { loadProfile } from "../../onboarding/flow";
import { normalizeGhanaPhone } from "../../../../src/phone.js";
import { DemoBadge } from "../DemoBadge";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AudioLines, MessageCirclePlus, Phone, SendHorizontal, Volume2, VolumeX, X } from "lucide-react";
import { formatCedis, pesewas } from "../../../../src/money.js";
import { SAMPLES } from "../../voice/samples";
import type { AssistantKind } from "../../voice/assistant";
import type { BillHandoff, VoiceSession, VoiceState } from "../../voice/session";
import { assistantText, requestText, type Language, type Strings } from "../../i18n";
import { DossierSheet } from "../DossierSheet";
import { ICON } from "../icon";
import { ApprovalSheet } from "./ApprovalSheet";
import { ConfirmCard } from "./ConfirmCard";
import { ConsentSheet } from "./ConsentSheet";
import { giveVoiceConsent, hasVoiceConsent, withdrawVoiceConsent } from "../../voice/speech";
import { repliesMuted, sayMoney, setRepliesMuted, speakable, spokenReply, type SpeechOutput } from "../../voice/voice-out";
import { Orb } from "./Orb";
import { ResultCard } from "./ResultCard";
import { UssdCard } from "./UssdCard";
import { VoiceMode, type VoiceModeStatus } from "./VoiceMode";
import { UssdConfirm } from "./UssdConfirm";
import { MOMO_NETWORKS, networkName, onAndroid, savedNetwork, stringsForNetwork, telLink, type UssdHandoff } from "../../voice/ussd";
import { COMMON_BANKS, bankById } from "../../voice/banks";
import { canScanBill, inNativeApp, noPhoneVoice, onNoPhoneVoice, runNativeUssd, scanBillPhoto, type UssdUpdate } from "../../native/bridge";
import { billRequest, readBill, readPayment } from "../../bills/photo/read-bill";
import { talkOverOn } from "../../voice/barge-in";
import { looksEnglish } from "../../voice/smalltalk";
import { callLink } from "../../voice/calls";

/** "0241234567" → "024 123 4567". */
const spacedNumber = (n: string) => `${n.slice(0, 3)} ${n.slice(3, 6)} ${n.slice(6)}`;
import { outcomeOf } from "../../activity/menu";
import { endsConversation } from "../../voice/conversation";

type Props = {
  session: VoiceSession;
  t: Strings;
  language: Language;
  onClose: () => void;
  /** Opened from "Type a request": focus the box. */
  startTyping?: boolean;
  /** Reads replies aloud (English; Twi when a Twi voice is on). */
  voiceOut?: SpeechOutput;
  /** The user hid balances on Home: never read them aloud. */
  hideBalances?: boolean;
  /** Bills, airtime and data continue on the Bills screen, filled in. */
  onOpenBills?: (handoff: BillHandoff) => void;
  onOpenCash?: (handoff: NonNullable<VoiceState["cashHandoff"]>) => void;
  onOpenInsights?: (question: string) => void;
  /** FRAUD-001: the Safety screen (report: start at the report form). */
  onOpenSafety?: (report: boolean) => void;
  /** Real mode: the Networks screen (MTN, Telecel, AT), offered among the starters. */
  onOpenNetworks?: () => void;
  onOpenRule?: (rule: NonNullable<VoiceState["ruleHandoff"]>) => void;
  /** A rule that exists: the Automation screen asks the user to confirm the change. */
  onOpenRuleControl?: (control: NonNullable<VoiceState["ruleControl"]>) => void;
  /** The conversation is the home screen: no close button, a greeting with suggestions, and the bar's mic listens here. */
  home?: { onNewChat: () => void; listenNow: boolean; onListened: () => void };
};

/**
 * Replies read aloud, menus dialled and calls opened, kept outside the screen: going to Activity or
 * Home and back to the chat shows them again but never repeats them (a balance check runs only when asked).
 */
const done = new WeakSet<object>();

export function VoiceScreen({ session, t, language, onClose, startTyping = false, voiceOut, hideBalances = false, onOpenBills, onOpenCash, onOpenRule, onOpenRuleControl, onOpenInsights, onOpenSafety, onOpenNetworks, home }: Props) {
  const state = useSyncExternalStore(session.subscribe, session.getState);
  const { phase } = state;
  const scroller = useRef<HTMLDivElement>(null);
  const [dossierOpen, setDossierOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [kind, setKind] = useState<AssistantKind>(null);
  useEffect(() => {
    // Ask again until the server answers: the test site can take up to a minute to wake up, and a
    // single failed check would otherwise leave typing switched off.
    let live = true;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
      clearTimeout(timer);
      void session.assistant?.kind().then((k) => {
        if (!live) return;
        setKind(k);
        if (k === null && ++tries < 40) timer = setTimeout(check, 3_000);
      });
    };
    check();
    window.addEventListener("online", check);
    return () => {
      live = false;
      clearTimeout(timer);
      window.removeEventListener("online", check);
    };
  }, [session]);
  const canType = session.assistant !== undefined && kind !== null;
  const input = useRef<HTMLInputElement>(null);
  const realMic = session.canListen && kind !== null;
  const [consented, setConsented] = useState(hasVoiceConsent);
  const [asking, setAsking] = useState(false);
  // English with the phone's voice; Twi only with a Twi voice (Khaya's, through our server).
  const canSpeak = voiceOut?.available === true && (language === "en" || voiceOut.canSpeak?.(language) === true);
  const [muted, setMuted] = useState(repliesMuted);
  // The Android app said this phone has no voice for replies: say how to fix it, once.
  const [voiceMissing, setVoiceMissing] = useState(noPhoneVoice);
  useEffect(() => onNoPhoneVoice(() => setVoiceMissing(true)), []);
  /** The reply being read aloud, for voice mode's captions (words light up as they're said). */
  const [saying, setSaying] = useState<{ text: string; start: number; ms: number } | null>(null);
  const latest = state.messages.at(-1);
  // Read each new reply aloud once (not when muted, and never while listening).
  const spoken = useRef<unknown>(null);
  /** The reply being read aloud right now (what the microphone may hear back). */
  const sayingAloud = useRef<string | null>(null);
  /** Listening while the reply is still being read (talking over it). */
  const overTalk = useRef(false);
  /**
   * Hands-free conversation: started with the mic, it listens again after each spoken reply, like
   * talking to a person. It ends when the person types, taps Stop, says "stop" or "bye", isn't
   * heard, or has to tap something (MTN's menu, an approval).
   */
  const [talking, setTalking] = useState(false);
  /** The person's MoMo network, once linked (asked once on the chat home in real mode). */
  const [linkedNetwork, setLinkedNetwork] = useState(() => savedNetwork.get());
  const [ownNational] = useState(() => {
    const own = normalizeGhanaPhone(loadProfile()?.phone ?? "");
    return own.ok ? own.phone.national : null;
  });
  const talkingRef = useRef(false);
  talkingRef.current = talking;
  const stateRef = useRef(state);
  stateRef.current = state;
  const relisten = () => {
    const s = stateRef.current;
    if (!talkingRef.current) return;
    // The session may still be finishing its reply: listen as soon as it's done.
    if (s.phase === "speaking") return void (waitingToListen.current = true);
    if (conversationOver(s)) return setTalking(false);
    void session.listen();
  };
  /** The conversation stops here: a tap is needed, the mic failed, or the person said stop or bye. */
  const conversationOver = (s: typeof state) => {
    const lastAssistant = s.messages.filter((m) => m.from === "assistant").at(-1);
    const lastUser = s.messages.filter((m) => m.from === "user").at(-1);
    return (
      !["ready", "prepared", "success", "failure"].includes(s.phase) ||
      Boolean(s.ussd) ||
      (lastAssistant?.from === "assistant" && lastAssistant.message.kind === "mic_problem") ||
      (lastUser?.from === "user" && endsConversation(lastUser.text))
    );
  };
  const relistenRef = useRef(relisten);
  relistenRef.current = relisten;
  const waitingToListen = useRef(false);
  useEffect(() => {
    if (phase === "speaking" || !waitingToListen.current) return;
    waitingToListen.current = false;
    relistenRef.current();
  }, [phase]);
  useEffect(() => {
    if (!latest || done.has(latest)) return;
    // Seen now: coming back to the chat later never reads it again.
    done.add(latest);
    if (!canSpeak || muted || latest.from !== "assistant" || spoken.current === latest) return;
    spoken.current = latest;
    // Said in Twi when the person used Twi and there's a Twi voice; otherwise in the app's language.
    const say = latest.lang === "tw" && voiceOut?.canSpeak?.("tw") ? "tw" : language;
    const text = spokenReply(latest.message, { language: say, hideBalances, twi: say === "tw" ? true : canSpeak, n: latest.n });
    if (!text) return;
    setSaying({ text: assistantText(latest.message, say, latest.n), start: Date.now(), ms: Math.max(1500, text.length * 65) });
    sayingAloud.current = text;
    const after = () => {
      sayingAloud.current = null;
      setSaying(null);
      relistenRef.current();
    };
    // English words (an AI answer, a name, an untranslated line) are never read in the Twi voice's
    // accent: the phone's English voice reads them.
    if (say === "en" || looksEnglish(text)) voiceOut?.speak(text, after);
    else voiceOut?.speakIn?.(text, say, after);
  }, [latest, canSpeak, muted, language, hideBalances, voiceOut]);
  // A reply that can't be spoken (muted, no voice) ends the conversation: it needs the voice.
  useEffect(() => {
    if (talking && (muted || !canSpeak)) setTalking(false);
  }, [talking, muted, canSpeak]);

  /**
   * MTN's menu opens by itself on an Android phone, right after a tap or Enter (Chrome only opens
   * the dialer then). After a spoken request the person taps the big button. The number to type is
   * copied first, so it can be pasted when MTN asks.
   */
  const opened = useRef<UssdHandoff | null>(null);
  const [autoOpened, setAutoOpened] = useState<UssdHandoff | null>(null);
  // Inside the Android app: the phone dials and fills in MTN's menu itself, no tap needed.
  const [nativeRun, setNativeRun] = useState<{ handoff: UssdHandoff; update: UssdUpdate } | null>(null);
  useEffect(() => {
    const h = state.ussd;
    if (!h || opened.current === h || done.has(h)) return;
    opened.current = h;
    done.add(h);
    // Cash happens with an agent: nothing is dialled by itself (the card's button opens the menu if needed).
    if (h.purpose === "cash_out" || h.purpose === "cash_in") return;
    const speakOut = canSpeak && !muted;
    const native = runNativeUssd(
      h,
      {
        // Written for MTN; read with the person's own network's name on Telecel and AT.
        words: stringsForNetwork({ ...t.voice.ussd.native.card, ...t.voice.ussd.native.guided }, h.network),
        speak: speakOut && language === "en",
        speakResult: speakOut && language === "en" && !hideBalances,
      },
      (update) => {
        setNativeRun((run) => (run && run.handoff !== h ? run : { handoff: h, update }));
        // The network's own last word goes into Activity (sends, bills, banks, loans, data).
        const outcome = outcomeOf(update.status);
        if (outcome) void session.reportMenu(h, outcome, "network", update.text);
        // *124#: MTN's answer comes back while the app is open: read it out.
        if (update.status === "result" && update.text && h.purpose === "airtime_balance" && speakOut && language === "en" && !hideBalances) {
          // MTN writes "GHS5.00": said as "5 Ghana cedis", the number first.
          voiceOut?.speak(speakable(sayMoney(t.voice.ussd.native.spokenResult(update.text))));
        }
      },
    );
    if (native) return;
    if (!onAndroid()) return;
    const activation = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation;
    if (activation && !activation.isActive) return;
    if (h.send) void navigator.clipboard?.writeText(h.send.national).catch(() => {});
    setAutoOpened(h);
    window.location.href = telLink(h.code);
  }, [state.ussd]);
  // Listening stops the voice, except while talking over it: then the voice stops when words come.
  // A call asked for on an Android phone: the dialer opens with the number (the person presses call).
  const calledFor = useRef<unknown>(null);
  useEffect(() => {
    const c = state.call;
    if (!c || calledFor.current === c || done.has(c)) return;
    calledFor.current = c;
    done.add(c);
    if (!onAndroid()) return;
    const activation = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation;
    if (!inNativeApp() && activation && !activation.isActive) return;
    window.location.href = callLink(c.national);
  }, [state.call]);
  useEffect(() => {
    if (phase === "listening" && !overTalk.current) voiceOut?.stop();
  }, [phase, voiceOut]);
  useEffect(() => {
    if (!overTalk.current || !state.transcript) return;
    overTalk.current = false;
    sayingAloud.current = null;
    voiceOut?.stop();
    setSaying(null);
  }, [state.transcript, voiceOut]);
  // In a spoken conversation, the microphone opens while the reply is still being read.
  useEffect(() => {
    if (phase !== "listening") overTalk.current = false;
    const echo = sayingAloud.current;
    // Not in Twi: Twi is recorded and sent whole to Khaya, which writes the app's own Twi voice down
    // a little differently, so it can't be told apart and would be taken as the person's words.
    // In Twi the mic opens when the reply ends.
    if (!talking || !echo || !talkOverOn() || conversationOver(state) || session.listensInTwi) return;
    // Listen over the reply (again, if a listen ended while it's still talking), after a breath.
    const t = setTimeout(() => {
      if (sayingAloud.current !== echo || !talkingRef.current) return;
      overTalk.current = true;
      void session.listen(echo);
    }, overTalk.current ? 250 : 0);
    return () => clearTimeout(t);
  }, [phase, saying, talking]);
  useEffect(() => () => voiceOut?.stop(), [voiceOut]);
  const toggleMute = () => {
    setRepliesMuted(!muted);
    setMuted(!muted);
    if (!muted) voiceOut?.stop();
  };
  const tapMic = () => {
    voiceOut?.stop();
    sayingAloud.current = null;
    overTalk.current = false;
    if (home && realMic && canSpeak && !muted) setTalking(true);
    if (phase === "prepared" && !realMic) return input.current?.focus();
    if (!realMic) return void session.start(SAMPLES[0]?.id ?? "");
    if (consented) return void session.listen();
    setAsking(true);
  };
  // ---- Voice mode: the whole screen for talking (switch in the header, remembered) ----
  const canVoiceMode = home !== undefined && realMic && voiceOut?.available === true;
  const [voiceMode, setVoiceModeState] = useState(() => {
    try {
      return localStorage.getItem(VOICE_MODE_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [micMuted, setMicMuted] = useState(false);
  const setVoiceMode = (on: boolean) => {
    setVoiceModeState(on);
    try {
      localStorage.setItem(VOICE_MODE_KEY, on ? "1" : "0");
    } catch {
      /* private mode: not remembered */
    }
  };
  const stopTalkingNow = () => {
    setTalking(false);
    if (phase === "listening" || phase === "processing") session.cancel();
    voiceOut?.stop();
    setSaying(null);
  };
  const openVoiceMode = () => {
    setVoiceMode(true);
    setMicMuted(false);
    if (muted) {
      setRepliesMuted(false);
      setMuted(false);
    }
    // Listen at once (the switch is a tap); talking needs the replies on, set just above.
    voiceOut?.stop();
    if (phase === "prepared" || !consented) return tapMic();
    setTalking(true);
    void session.listen();
  };
  const closeVoiceMode = () => {
    stopTalkingNow();
    setVoiceMode(false);
  };
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!saying || !voiceMode) return;
    const id = setInterval(() => setTick((n) => n + 1), 120);
    return () => clearInterval(id);
  }, [saying, voiceMode]);
  void tick;
  const voiceModeStatus: VoiceModeStatus =
    phase === "listening" ? "listening" : phase === "processing" ? "thinking" : saying ? "speaking" : talking ? "thinking" : "paused";

  useEffect(() => {
    if (startTyping && canType) input.current?.focus();
  }, [startTyping, canType]);
  // The bar's mic on the chat home: listen here instead of opening another screen.
  const listenNow = home?.listenNow === true;
  const tapMicRef = useRef(tapMic);
  tapMicRef.current = tapMic;
  const onListened = home?.onListened;
  useEffect(() => {
    if (!listenNow) return;
    onListened?.();
    tapMicRef.current();
  }, [listenNow, onListened]);
  const c = t.voice.chat;
  const suggest = (text: string) => {
    if (!canType) return;
    setTalking(false);
    voiceOut?.stop();
    void session.ask(text);
  };
  const prefillSend = () => prefill(c.sendPrefill);
  /** Starts a request in the box, ready to finish ("Call ", "Send "): nothing is sent yet. */
  const prefill = (text: string) => {
    setTyped(text);
    requestAnimationFrame(() => {
      const box = input.current;
      if (!box) return;
      box.focus();
      box.setSelectionRange(box.value.length, box.value.length);
    });
  };
  // "Scan a bill" (Android 0.4.0+): the photo is read on the phone; only its words are used, and the
  // payment is checked and confirmed like any other before the network's menu opens.
  const scanBill = async () => {
    voiceOut?.stop();
    const scan = await scanBillPhoto();
    if (!scan.ok) {
      if (scan.error === "unreadable") void session.say(c.scanUnreadable);
      return;
    }
    actOnPhoto(scan.text);
  };
  /**
   * What a photo says to pay: a utility bill (biller named on it) goes through Pay Bill; a receipt,
   * invoice or payment request with a MoMo number or merchant ID becomes a send or MoMo Pay. Either
   * way the person checks it on the Please-confirm card first.
   */
  const actOnPhoto = (text: string) => {
    const bill = readBill(text);
    const payment = bill.biller ? null : readPayment(text);
    if (payment) {
      const amount = payment.amountMinor !== null ? ` ${formatCedis(pesewas(payment.amountMinor))}` : "";
      return void session.payFromPhoto(payment, payment.to === "number" ? c.photoPay(payment.national, amount) : c.photoMerchant(payment.merchant, amount));
    }
    // A shop or restaurant receipt (Melcom, a chop bar): a total, but no biller, account, MoMo number
    // or merchant ID. Say what was read and ask who to pay, never guess a payee.
    if (!bill.biller && !bill.account && bill.amountMinor !== null) return void session.say(c.scanNoPayee(formatCedis(pesewas(bill.amountMinor))));
    const request = billRequest(bill);
    if (request) void session.ask(request);
    else void session.say(c.scanUnreadable);
  };
  // The website (and older Android apps): a photo from the camera or the gallery, read in this browser.
  const photoInput = useRef<HTMLInputElement>(null);
  const [readingPhoto, setReadingPhoto] = useState(false);
  const scanBillOnWeb = async (photo: File | undefined) => {
    // Read even while the assistant is finishing a reply: a photo is never silently dropped.
    if (!photo) return;
    voiceOut?.stop();
    setReadingPhoto(true);
    try {
      const { readPhotoText } = await import("../../bills/photo/ocr");
      actOnPhoto(await readPhotoText(photo));
    } catch (error) {
      console.error("Reading the bill photo failed:", error);
      void session.say(c.scanUnreadable);
    } finally {
      setReadingPhoto(false);
      if (photoInput.current) photoInput.current.value = "";
    }
  };
  const chips = canType
    ? [
        { label: c.send, onClick: prefillSend },
        { label: c.balance, onClick: () => suggest(c.balance) },
        // Real mode sends through MTN's menu, so there's nothing to add up here yet: airtime instead.
        LIVE ? { label: c.airtime, onClick: () => suggest(c.airtime) } : { label: c.spent, onClick: () => suggest(c.spent) },
        { label: c.help, onClick: () => suggest(c.help) },
        ...(onOpenNetworks ? [{ label: t.networks.open, onClick: onOpenNetworks }] : []),
        { label: c.scanBill, onClick: () => (canScanBill() ? void scanBill() : photoInput.current?.click()) },
        ...(LIVE ? [{ label: c.buyAirtime, onClick: () => prefill(c.airtimePrefill) }, { label: c.callSomeone, onClick: () => prefill(c.callPrefill) }, { label: c.goals, onClick: () => suggest(c.goalsAsk) }] : []),
      ]
    : [];
  const dossier = dossierOpen ? (state.dispute ? { ok: true as const, dossier: state.dispute.dossier } : session.buildDossier()) : null;
  const lastMessage = useRef<HTMLLIElement>(null);

  const hasCard = phase === "clarification" || phase === "prepared" || phase === "success" || phase === "failure";

  // With a card on screen, show the assistant's latest words and the card from
  // the top, so the amount and any warning are never scrolled out of view.
  // Otherwise follow the conversation to the bottom.
  useEffect(() => {
    const box = scroller.current;
    if (!box) return;
    const top = hasCard && lastMessage.current ? lastMessage.current.offsetTop - 12 : box.scrollHeight;
    box.scrollTo({ top, behavior: "smooth" });
  }, [state.messages.length, phase, hasCard]);

  // Scripted sample phrases are a demo tool: never in real mode, where only the real microphone and typing are used.
  const idle = phase === "ready" || phase === "success" || phase === "failure";
  const showSamples = !LIVE && idle;
  /** With the card showing, the box takes a new amount (read on the device, no assistant needed). */
  const correcting = phase === "prepared";
  const boxEnabled = correcting || canType;
  const live = phase === "listening";

  return (
    <div className="relative flex h-full flex-col bg-canvas">
      <header className="flex items-center gap-2 px-3 pt-3 pb-2">
        {home ? (
          <span className="size-12" aria-hidden="true" />
        ) : (
          <button
            type="button"
            onClick={onClose}
            aria-label={t.voice.close}
            className="grid size-12 place-items-center rounded-full hover:bg-line/60 focus-visible:outline-2 focus-visible:outline-accent"
          >
            <X {...ICON} size={22} />
          </button>
        )}
        <h1 className="flex-1 text-center text-[1.375rem] font-semibold">{home ? c.title : t.voice.title}</h1>
        {home && state.messages.length > 0 && idle && (
          <button
            type="button"
            onClick={home.onNewChat}
            aria-label={c.newChat}
            title={c.newChat}
            className="grid size-12 place-items-center rounded-full hover:bg-line/60 focus-visible:outline-2 focus-visible:outline-accent"
          >
            <MessageCirclePlus {...ICON} size={22} />
          </button>
        )}
        {canVoiceMode && (
          <button
            type="button"
            role="switch"
            aria-checked={voiceMode}
            onClick={() => (voiceMode ? closeVoiceMode() : openVoiceMode())}
            className="flex min-h-9 items-center gap-1.5 rounded-full border border-line px-3 text-xs font-medium focus-visible:outline-2 focus-visible:outline-accent aria-checked:border-transparent aria-checked:bg-brand aria-checked:text-white"
          >
            <AudioLines {...ICON} size={16} />
            {t.voice.mode.toggle}
          </button>
        )}
        {canSpeak && (
          <button
            type="button"
            onClick={toggleMute}
            aria-pressed={!muted}
            aria-label={muted ? t.voice.unmuteReplies : t.voice.muteReplies}
            title={muted ? t.voice.unmuteReplies : t.voice.muteReplies}
            className="grid size-12 place-items-center rounded-full hover:bg-line/60 focus-visible:outline-2 focus-visible:outline-accent"
          >
            {muted ? <VolumeX {...ICON} size={22} /> : <Volume2 {...ICON} size={22} />}
          </button>
        )}
        <DemoBadge label={t.demoMode} className="mr-2" />
      </header>

      {/* The chat home: what the assistant is doing right now, with a way to stop it. */}
      {home && (phase === "listening" || phase === "processing") && (
        <div role="status" className="mx-auto mb-1 flex items-center gap-3 rounded-full glass py-1.5 pr-1.5 pl-4 text-sm">
          <span className={`size-2 rounded-full ${phase === "listening" ? "bg-accent" : "bg-brand dark:bg-hero-muted"} animate-pulse`} aria-hidden="true" />
          <span className="font-medium">{phase === "listening" ? t.voice.listening : t.voice.understanding}</span>
          <button
            type="button"
            onClick={() => {
              setTalking(false);
              session.cancel();
            }}
            className="min-h-8 rounded-full border border-line px-3 text-xs font-medium hover:border-error hover:text-error focus-visible:outline-2 focus-visible:outline-accent"
          >
            {t.voice.stop}
          </button>
        </div>
      )}
      {home && talking && phase !== "listening" && phase !== "processing" && (
        <div role="status" data-testid="talking" className="mx-auto mb-1 flex items-center gap-3 rounded-full glass py-1.5 pr-1.5 pl-4 text-sm">
          <span className="size-2 rounded-full bg-accent" aria-hidden="true" />
          <span className="font-medium">{t.voice.talking}</span>
          <button
            type="button"
            onClick={() => {
              setTalking(false);
              voiceOut?.stop();
            }}
            className="min-h-8 rounded-full border border-line px-3 text-xs font-medium hover:border-error hover:text-error focus-visible:outline-2 focus-visible:outline-accent"
          >
            {t.voice.endTalk}
          </button>
        </div>
      )}

      {state.language && (
        <p className="text-center">
          <span className="rounded-full bg-brand/10 px-2.5 py-1 text-xs font-medium text-ink dark:bg-white/10">
            {t.voice.detected[state.language]}
          </span>
        </p>
      )}

      <div ref={scroller} className="relative flex-1 space-y-3 overflow-y-auto px-5 py-4">
        {state.messages.length === 0 && !live && !home && (
          <p className="pt-10 text-center text-2xl font-semibold tracking-[-0.02em]">{t.voicePrompt}</p>
        )}

        {home && state.messages.length === 0 && !live && (
          <section aria-label={t.voice.homeAsk} className="pt-4">
            <div className="flex items-start gap-3">
              <span className="companion mt-1 size-9 shrink-0 rounded-full" aria-hidden="true" />
              <div className="max-w-[85%] rounded-2xl rounded-tl-md glass px-4 py-3 leading-[1.45]">
                <p className="font-semibold">{session.userName() ? t.voice.homeAskNamed(session.userName()!) : t.voice.homeAsk}</p>
                <p className="mt-1 text-sm text-muted">{c.intro}</p>
              </div>
            </div>
            {chips.length > 0 && (
              <div className="mt-4 pl-12">
                <p className="mb-2 text-xs text-muted">{c.suggestions}</p>
                <div className="flex flex-wrap gap-2">
                  {chips.map((chip) => (
                    <button
                      key={chip.label}
                      type="button"
                      onClick={chip.onClick}
                      className="min-h-10 rounded-full border border-line bg-surface px-3.5 text-sm hover:border-accent focus-visible:outline-2 focus-visible:outline-accent"
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

        {/* Real mode: link the sign-in number's MoMo once (network confirmed by the person). */}
        {LIVE && home !== undefined && !(linkedNetwork ?? savedNetwork.get()) && ownNational && (
          <LinkMomo t={t} phone={ownNational} onLinked={(n) => (setLinkedNetwork(n), void session.say(t.networks.link.done(networkName(n, true))))} />
        )}

        <ul className="space-y-3" aria-live="polite">
          {state.messages.map((m, i) =>
            m.from === "user" ? (
              <li key={i} className="ml-auto max-w-[80%] rounded-[1.375rem] rounded-br-md bg-brand px-4 py-3 text-hero-text dark:bg-[#eceef8] dark:text-[#0d1030]">
                <span className="sr-only">{t.voice.you}: </span>
                {m.text}
              </li>
            ) : (
              <li
                key={i}
                ref={i === state.messages.length - 1 ? lastMessage : undefined}
                className="max-w-[85%] rounded-[1.375rem] rounded-bl-md border border-line bg-surface px-4 py-3 leading-[1.5] dark:border-white/[0.08] dark:bg-white/[0.05]"
              >
                {assistantText(m.message, m.lang ?? language, m.n)}
              </li>
            ),
          )}
        </ul>

        {/* "Which network is your mobile money on?": one tap, remembered on this phone. */}
        {!live && phase === "ready" && state.networkQuestion && (
          <div className="flex flex-wrap gap-2" role="group" aria-label={t.voice.ussd.whichNetwork} data-testid="network-choice">
            {MOMO_NETWORKS.map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => void session.chooseNetwork(n)}
                className="min-h-11 rounded-full border border-line bg-surface px-4 text-sm font-medium hover:border-accent focus-visible:outline-2 focus-visible:outline-accent"
              >
                {networkName(n, true)}
              </button>
            ))}
          </div>
        )}

        {/* "Which bank do you send from?": the most used banks to tap; any other can be typed. */}
        {!live && phase === "ready" && state.bankQuestion && (
          <div className="flex flex-wrap gap-2" role="group" aria-label={t.voice.ussd.toBank} data-testid="bank-choice">
            {COMMON_BANKS.flatMap((id) => {
              const bank = bankById(id);
              return bank ? [bank] : [];
            }).map((bank) => (
              <button
                key={bank.id}
                type="button"
                onClick={() => void session.chooseBank(bank.id)}
                className="min-h-11 rounded-full border border-line bg-surface px-4 text-sm font-medium hover:border-accent focus-visible:outline-2 focus-visible:outline-accent"
              >
                {bank.name}
              </button>
            ))}
          </div>
        )}

        {/* After chat, a "didn't understand" or a help answer, offer the same tappable starters as the greeting. */}
        {!live && phase === "ready" && chips.length > 0 && followUpChips(state.messages.at(-1)) && (
          <div className="flex flex-wrap gap-2" data-testid="reply-suggestions">
            {chips.map((chip) => (
              <button
                key={chip.label}
                type="button"
                onClick={chip.onClick}
                className="min-h-10 rounded-full border border-line bg-surface px-3.5 text-sm hover:border-accent focus-visible:outline-2 focus-visible:outline-accent"
              >
                {chip.label}
              </button>
            ))}
          </div>
        )}

        {live && (
          <p className="ml-auto max-w-[80%] rounded-2xl rounded-br-md border-2 border-dashed border-accent px-4 py-2.5 text-ink">
            {state.transcript}
            <span className="caret ml-0.5 inline-block h-4 w-0.5 translate-y-0.5 bg-accent" aria-hidden="true" />
          </p>
        )}

        {phase === "clarification" && state.accounts.length > 0 && (
          <div className="grid gap-2">
            {state.accounts.map((account) => {
              const usable = account.status === "ok";
              return (
                <button
                  key={account.accountId}
                  type="button"
                  disabled={!usable}
                  onClick={() => void session.chooseAccount(account.accountId)}
                  className={`flex min-h-12 items-center justify-between gap-3 rounded-2xl border bg-surface px-4 py-2 text-left focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60 ${
                    account.recommended ? "border-accent" : "border-line hover:border-accent"
                  }`}
                >
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-2 font-medium">
                      {account.name}
                      {account.recommended && <span className="rounded-full bg-accent/15 px-2 py-0.5 text-xs font-semibold text-ink">{t.voice.route.cheapest}</span>}
                    </span>
                    <span className="block text-xs text-muted">
                      {usable && account.fee !== null
                        ? [t.voice.route.fee(formatCedis(account.fee)), account.arrival ? t.voice.route.arrival[account.arrival] : null].filter(Boolean).join(" · ")
                        : t.voice.route.status[account.status]}
                    </span>
                  </span>
                  <span className="money shrink-0 text-sm text-muted">
                    {hideBalances ? "••••" : account.available === null ? t.voice.balanceUnavailable : formatCedis(account.available)}
                  </span>
                </button>
              );
            })}
            <p className="text-xs text-muted">{t.voice.route.note}</p>
          </div>
        )}

        {phase === "clarification" && state.accounts.length === 0 && (
          <div className="flex flex-wrap gap-2">
            {state.options.map((option) => (
              <button
                key={option.contactId}
                type="button"
                onClick={() => void session.chooseRecipient(option.contactId)}
                className="min-h-12 rounded-2xl glass px-4 py-2 text-left hover:border-accent focus-visible:outline-2 focus-visible:outline-accent"
              >
                <span className="block font-medium">{option.name}</span>
                <span className="money block text-xs text-muted">
                  {option.masked}
                  {option.network ? ` · ${option.network}` : ""}
                </span>
              </button>
            ))}
          </div>
        )}

        {(phase === "prepared" || phase === "authentication" || (phase === "listening" && state.prepared)) && state.prepared && (
          <ConfirmCard
            prepared={state.prepared}
            changed={state.changed}
            t={t}
            onConfirm={(acknowledged) => void session.confirm(acknowledged)}
            onReportScam={() => void session.reportScam()}
            onChangeAmount={() => input.current?.focus()}
            onUseCheaper={() => void session.useCheaperRoute()}
            onCancel={() => session.cancel()}
            plain={home !== undefined}
          />
        )}

        {phase === "ready" && state.noteQuestion && (
          <div className="flex flex-wrap gap-2" role="group" aria-label={t.voice.plain.noteBox}>
            {t.voice.plain.notes.map((note) => (
              <button
                key={note}
                type="button"
                onClick={() => void session.ask(note)}
                className="min-h-10 rounded-full border border-line bg-surface px-3.5 text-sm hover:border-accent focus-visible:outline-2 focus-visible:outline-accent"
              >
                {note}
              </button>
            ))}
            <button
              type="button"
              onClick={() => void session.skipNote()}
              className="min-h-10 rounded-full border border-accent px-3.5 text-sm font-medium hover:bg-accent/10 focus-visible:outline-2 focus-visible:outline-accent"
            >
              {t.voice.plain.skip}
            </button>
            <button
              type="button"
              onClick={() => session.cancel()}
              className="min-h-10 rounded-full border border-line px-3.5 text-sm hover:border-error hover:text-error focus-visible:outline-2 focus-visible:outline-accent"
            >
              {t.voice.cancel}
            </button>
          </div>
        )}

        {phase === "ready" && state.handoff && onOpenBills && (
          <button
            type="button"
            onClick={() => onOpenBills(state.handoff!)}
            className="min-h-12 w-full rounded-2xl bg-brand px-4 font-medium text-white focus-visible:outline-2 focus-visible:outline-accent dark:bg-accent dark:text-brand"
          >
            {t.queue.openBills}
          </button>
        )}

        {phase === "ready" && state.ussdConfirm && (
          <UssdConfirm
            handoff={state.ussdConfirm}
            t={t}
            onSend={() => {
              voiceOut?.stop();
              void session.confirmUssd();
            }}
            onCancel={() => {
              voiceOut?.stop();
              setTalking(false);
              void session.cancelUssd();
            }}
          />
        )}
        {phase === "ready" && state.call && (
          <section data-testid="call-card" className="glass rounded-2xl p-4">
            <p className="text-sm text-muted">{t.voice.call.title}</p>
            <p className="mt-1 text-lg font-semibold tabular-nums">{state.call.name ?? spacedNumber(state.call.national)}</p>
            {state.call.name && <p className="text-sm text-muted tabular-nums">{spacedNumber(state.call.national)}</p>}
            <a
              href={callLink(state.call.national)}
              className="glow-button mt-3 flex min-h-12 items-center justify-center gap-2 rounded-2xl font-medium"
            >
              <Phone {...ICON} size={20} />
              {t.voice.call.button}
            </a>
            <p className="mt-2 text-xs text-muted">{t.voice.call.note}</p>
          </section>
        )}
        {phase === "ready" && state.ussd && <UssdCard handoff={state.ussd} t={t} autoOpened={autoOpened === state.ussd} native={nativeRun?.handoff === state.ussd ? nativeRun.update : null} />}
        {/* Kept in Activity: when the phone can't read the network's answer, the person says how it went. */}
        {phase === "ready" && state.ussd && session.recordsMenu(state.ussd) && !(nativeRun?.handoff === state.ussd && outcomeOf(nativeRun.update.status)) && (
          <MenuOutcome key={state.ussd.code + (state.ussd.send?.national ?? "")} t={t} onAnswer={(status) => session.reportMenu(state.ussd!, status, "person")} />
        )}

        {phase === "ready" && state.cashHandoff && onOpenCash && (
          <button
            type="button"
            onClick={() => onOpenCash(state.cashHandoff!)}
            className="min-h-12 w-full rounded-2xl bg-brand px-4 font-medium text-white focus-visible:outline-2 focus-visible:outline-accent dark:bg-accent dark:text-brand"
          >
            {t.queue.openCash}
          </button>
        )}

        {(phase === "ready" || phase === "failure") && state.safetyHandoff && onOpenSafety && (
          <button
            type="button"
            onClick={() => onOpenSafety(state.safetyHandoff!.report)}
            className="min-h-12 w-full rounded-2xl bg-brand px-4 font-medium text-white focus-visible:outline-2 focus-visible:outline-accent dark:bg-accent dark:text-brand"
          >
            {t.queue.openSafety}
          </button>
        )}

        {phase === "ready" && state.insightsHandoff && onOpenInsights && (
          <button
            type="button"
            onClick={() => onOpenInsights(state.insightsHandoff!.question)}
            className="min-h-12 w-full rounded-2xl bg-brand px-4 font-medium text-white focus-visible:outline-2 focus-visible:outline-accent dark:bg-accent dark:text-brand"
          >
            {t.queue.openInsights}
          </button>
        )}

        {phase === "ready" && state.ruleControl && onOpenRuleControl && (
          <button
            type="button"
            onClick={() => onOpenRuleControl(state.ruleControl!)}
            className="min-h-12 w-full rounded-2xl bg-brand px-4 font-medium text-white focus-visible:outline-2 focus-visible:outline-accent dark:bg-accent dark:text-brand"
          >
            {t.queue.openRules}
          </button>
        )}

        {phase === "ready" && state.ruleHandoff && onOpenRule && (
          <button
            type="button"
            onClick={() => onOpenRule(state.ruleHandoff!)}
            className="min-h-12 w-full rounded-2xl bg-brand px-4 font-medium text-white focus-visible:outline-2 focus-visible:outline-accent dark:bg-accent dark:text-brand"
          >
            {t.queue.reviewRule}
          </button>
        )}

        {(phase === "ready" || phase === "success" || phase === "failure") && state.queue.length > 0 && (
          <section aria-label={t.queue.waiting(state.queue.length)} className="rounded-2xl border border-dashed border-line p-3">
            <p className="mb-2 text-xs text-muted">{t.queue.waiting(state.queue.length)}</p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void session.next()}
                className="min-h-12 flex-1 rounded-xl border border-accent bg-surface px-3 text-left text-sm font-medium focus-visible:outline-2 focus-visible:outline-accent"
              >
                {t.queue.next(requestText(state.queue[0]!, language === "en"))}
              </button>
              <button
                type="button"
                onClick={() => session.skipNext()}
                className="min-h-12 rounded-xl border border-line bg-surface px-4 text-sm font-medium focus-visible:outline-2 focus-visible:outline-accent"
              >
                {t.queue.skip}
              </button>
            </div>
          </section>
        )}

        {phase === "success" && state.saveOffer && <SaveOffer offer={state.saveOffer} t={t} onSave={(nickname) => session.saveRecipient(nickname)} />}

        {(phase === "success" || phase === "failure") && state.result && (
          <ResultCard
            result={state.result}
            prepared={state.prepared}
            transaction={state.transaction}
            t={t}
            onNew={() => session.reset()}
            onReceipt={() => session.receipt()}
            onCheckStatus={() => void session.checkStatus()}
            onDossier={() => setDossierOpen(true)}
            disputeCaseId={state.dispute?.caseId ?? null}
          />
        )}
      </div>

      <div className={`border-t border-line bg-surface px-5 pt-3 ${home ? "pb-3" : "pb-[max(env(safe-area-inset-bottom),16px)]"}`}>
        <input
          ref={photoInput}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          data-testid="bill-photo-input"
          onChange={(e) => void scanBillOnWeb(e.target.files?.[0])}
        />
        {readingPhoto && (
          <p role="status" className="px-5 pb-2 text-sm text-muted" data-testid="reading-bill">
            {c.scanReading}
          </p>
        )}
        {home && idle && !state.noteQuestion && state.messages.length > 0 && chips.length > 0 && (
          <div className="-mx-5 mb-2 flex gap-2 overflow-x-auto px-5 pb-1 [scrollbar-width:none]">
            {chips.map((chip) => (
              <button
                key={chip.label}
                type="button"
                onClick={chip.onClick}
                className="min-h-9 shrink-0 rounded-full border border-line px-3 text-sm whitespace-nowrap hover:border-accent focus-visible:outline-2 focus-visible:outline-accent"
              >
                {chip.label}
              </button>
            ))}
          </div>
        )}
        {(idle || correcting) && (
          <form
            className={home ? "" : "mb-3"}
            onSubmit={(e) => {
              e.preventDefault();
              if (!boxEnabled || typed.trim() === "") return;
              setTalking(false);
              void (correcting ? session.correct(typed) : session.ask(typed));
              setTyped("");
            }}
          >
            <label htmlFor="assistant-text" className={home ? "sr-only" : "text-xs text-muted"}>
              {correcting ? t.voice.correctLabel : t.voice.typeLabel}
            </label>
            <div className="mt-1 flex gap-2">
              <input
                id="assistant-text"
                ref={input}
                value={typed}
                onChange={(e) => {
                  // Typing interrupts: the voice stops (and a spoken conversation ends).
                  if (sayingAloud.current || talking) stopTalkingNow();
                  sayingAloud.current = null;
                  setTyped(e.target.value);
                }}
                maxLength={500}
                disabled={!boxEnabled}
                autoComplete="off"
                placeholder={correcting ? (home ? t.voice.plain.box : t.voice.correctPlaceholder) : state.noteQuestion ? t.voice.plain.noteBox : t.voice.typePlaceholder}
                aria-describedby="assistant-text-hint"
                className="min-h-12 w-0 min-w-0 flex-1 rounded-2xl border border-line bg-canvas px-4 text-base disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-accent"
              />
              <button
                type="submit"
                disabled={!boxEnabled || typed.trim() === ""}
                aria-label={t.voice.typeSend}
                className="grid size-12 place-items-center rounded-full bg-brand text-hero-text disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-accent"
              >
                <SendHorizontal {...ICON} size={20} />
              </button>
            </div>
            <p id="assistant-text-hint" className={home && (canType || correcting) ? "sr-only" : "mt-1 text-xs text-muted"}>
              {correcting
                ? t.voice.correctHint
                : !canType
                  ? LIVE
                    ? t.voice.typeConnecting
                    : t.voice.typeNeedsApi
                  : kind === "demo_rules"
                    ? `${LIVE ? t.voice.typeRules : t.voice.typeDemoRules} ${t.voice.typeHint}`
                    : t.voice.typeHint}
            </p>
            {/* Plainly visible: the AI (Groq, free) understands everyday sentences in English and Twi. */}
            {kind === "ai" && !correcting && (
              <p data-testid="ai-on" className="mt-1 flex items-center gap-1.5 text-xs text-muted">
                <span className="size-1.5 rounded-full bg-success" aria-hidden="true" />
                {t.voice.aiOn}
              </p>
            )}
            {voiceMissing && (
              <p role="status" data-testid="no-phone-voice" className="mt-1 text-xs text-warning">
                {t.voice.noPhoneVoice}
              </p>
            )}
          </form>
        )}
        {showSamples && (
          <div className="mb-3">
            <p className="text-xs text-muted">{t.voice.simulated}</p>
            <div className="-mx-5 mt-2 flex gap-2 overflow-x-auto px-5 pb-1 [scrollbar-width:none]">
              {SAMPLES.map((sample) => (
                <button
                  key={sample.id}
                  type="button"
                  onClick={() => void session.start(sample.id)}
                  className="min-h-10 shrink-0 rounded-full border border-line px-3 text-sm whitespace-nowrap hover:border-accent"
                >
                  “{sample.utterance}”
                </button>
              ))}
            </div>
          </div>
        )}
        {/* On the chat home the bar's mic starts listening; the orb shows only while it listens or works. */}
        {(!home || !(idle || phase === "prepared" || phase === "clarification")) && (
          <Orb
            phase={phase}
            t={t}
            onTap={tapMic}
            onCancel={() => session.cancel()}
            compact={hasCard || home !== undefined}
          />
        )}
        {idle && !home && (!LIVE || realMic) && (
          <p className="mt-2 text-center text-xs text-muted">
            {realMic ? (session.listensInTwi ? t.voice.micRealTwi : t.voice.micReal) : t.voice.micScripted}
            {realMic && consented && (
              <>
                {" · "}
                <button
                  type="button"
                  className="underline underline-offset-2 hover:text-ink"
                  onClick={() => {
                    withdrawVoiceConsent();
                    setConsented(false);
                  }}
                >
                  {t.voice.micTurnOff}
                </button>
              </>
            )}
          </p>
        )}
      </div>

      {voiceMode && canVoiceMode && (
        <VoiceMode
          t={t}
          languageLabel={language === "en" ? "English" : "Twi"}
          status={voiceModeStatus}
          heard={phase === "listening" ? state.transcript : (state.messages.filter((m) => m.from === "user").at(-1) as { text: string } | undefined)?.text ?? ""}
          reply={saying?.text ?? (latest?.from === "assistant" ? assistantText(latest.message, language) : "")}
          progress={saying ? Math.min(1, (Date.now() - saying.start) / saying.ms) : null}
          chip={voiceModeChip(t, state.ussd ?? null, nativeRun)}
          muted={micMuted}
          onOrb={() => {
            setMicMuted(false);
            openVoiceMode();
          }}
          onMute={() => {
            if (micMuted) return openVoiceMode();
            stopTalkingNow();
            setMicMuted(true);
          }}
          onEnd={closeVoiceMode}
          onType={() => {
            closeVoiceMode();
            requestAnimationFrame(() => input.current?.focus());
          }}
          onDetails={hasCard || state.ussdConfirm || (state.ussd && !(nativeRun?.handoff === state.ussd && nativeRun.update.status !== "menus_off")) ? closeVoiceMode : null}
        />
      )}
      {asking && (
        <ConsentSheet
          t={t}
          onAllow={() => {
            giveVoiceConsent();
            setConsented(true);
            setAsking(false);
            void session.listen();
          }}
          onLater={() => {
            setAsking(false);
            input.current?.focus();
          }}
        />
      )}

      {dossier?.ok && (
        <DossierSheet
          dossier={dossier.dossier}
          caseId={state.dispute?.caseId ?? null}
          t={t}
          onSubmit={() => session.submitDispute()}
          onClose={() => setDossierOpen(false)}
        />
      )}

      {phase === "authentication" && state.authorisation && state.prepared && (
        <ApprovalSheet
          providerName={state.authorisation.providerName}
          prepared={state.prepared}
          t={t}
          onApprove={() => void session.approve()}
          onDecline={() => void session.decline()}
          {...(state.authorisation.simulated
            ? {}
            : { real: { instructions: state.authorisation.instructions, waiting: state.authorisation.waiting, onCancel: () => session.cancel() } })}
        />
      )}
    </div>
  );
}

/** After paying someone new: save them, with an optional nickname (REC-09). Kept on this phone. */
function SaveOffer({ offer, t, onSave }: { offer: { name: string; masked: string; saved: boolean }; t: Strings; onSave: (nickname?: string) => string | null }) {
  const r = t.recipients;
  const [nickname, setNickname] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  if (offer.saved) {
    return (
      <p role="status" className="rounded-2xl border border-success/40 bg-success/10 p-3 text-sm text-success">
        {r.offerSaved(offer.name)}
      </p>
    );
  }
  return (
    <form
      className="rounded-2xl glass p-4"
      onSubmit={(e) => {
        e.preventDefault();
        const error = onSave(nickname.trim() || undefined);
        setProblem(error ? r.errors[error as keyof typeof r.errors] : null);
      }}
    >
      <p className="text-sm font-medium">{r.offer(offer.name)}</p>
      <p className="money text-xs text-muted">{offer.masked}</p>
      <div className="mt-2 flex gap-2">
        <label htmlFor="save-nickname" className="sr-only">
          {r.nickname}
        </label>
        <input
          id="save-nickname"
          value={nickname}
          maxLength={30}
          onChange={(e) => setNickname(e.target.value)}
          placeholder={r.nicknameHint}
          className="min-h-11 flex-1 rounded-xl border border-line bg-canvas px-3 text-sm"
        />
        <button type="submit" className="min-h-11 rounded-xl bg-brand px-4 text-sm font-medium text-white dark:bg-accent dark:text-brand">
          {r.save}
        </button>
      </div>
      {problem && (
        <p role="alert" className="mt-1 text-xs text-error">
          {problem}
        </p>
      )}
    </form>
  );
}

const VOICE_MODE_KEY = "vfVoiceMode";

/** Voice mode's one line about MTN's menu, when the phone is doing it (Android app). */
function voiceModeChip(t: Strings, handoff: UssdHandoff | null, run: { handoff: UssdHandoff; update: UssdUpdate } | null): string | null {
  if (!handoff || !run || run.handoff !== handoff) return null;
  const n = t.voice.ussd.native;
  switch (run.update.status) {
    case "starting":
    case "filling":
      return handoff.purpose === "airtime_balance" ? n.asking(handoff.code) : handoff.purpose === "send" || handoff.purpose === "balance" ? n.filling : t.voice.ussd.opening(handoff.code);
    case "pin":
      return n.pin;
    case "result":
      return run.update.text ? `${n.result} ${run.update.text}` : null;
    case "lost":
      return n.lost;
    default:
      return null;
  }
}

/** Replies after which the starter suggestions are worth showing again. */
function followUpChips(m: VoiceState["messages"][number] | undefined): boolean {
  if (m?.from !== "assistant") return false;
  const kind = m.message.kind;
  if (kind === "small_talk") return m.message.topic !== "thanks" && m.message.topic !== "goodbye";
  return kind === "only_transfers" || (kind === "assistant_error" && m.message.error === "assistant_unclear");
}

/** "Did it go through?" after a menu payment the phone can't read: the answer goes into Activity. */
function MenuOutcome({ t, onAnswer }: { t: Strings; onAnswer: (status: "successful" | "failed") => Promise<boolean> }) {
  const [said, setSaid] = useState<"successful" | "failed" | null>(null);
  const answer = (status: "successful" | "failed") => {
    setSaid(status);
    void onAnswer(status);
  };
  if (said) return <p role="status" data-testid="menu-outcome-saved" className="text-sm text-muted">{t.activityMenu.saved}</p>;
  return (
    <div data-testid="menu-outcome" className="rounded-2xl border border-line bg-surface p-3">
      <p className="text-sm font-medium">{t.activityMenu.ask}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" onClick={() => answer("successful")} className="min-h-11 rounded-full border border-line px-4 text-sm font-medium hover:border-accent focus-visible:outline-2 focus-visible:outline-accent">
          {t.activityMenu.yes}
        </button>
        <button type="button" onClick={() => answer("failed")} className="min-h-11 rounded-full border border-line px-4 text-sm font-medium hover:border-accent focus-visible:outline-2 focus-visible:outline-accent">
          {t.activityMenu.no}
        </button>
      </div>
    </div>
  );
}
