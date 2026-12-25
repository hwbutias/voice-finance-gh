/**
 * The pop-up assistant (see assist.ts): a card at the bottom of the screen over whatever app was
 * open, listening as soon as it appears. Design: docs/previews/assistant-popup.png.
 */
import { useEffect, useRef, useState } from "react";
import { ApiClient } from "../api/client";
import { ApiTextAssistant, type ChatTurn } from "../voice/assistant";
import { BrowserSpeech, hasVoiceConsent, type SpeechInput } from "../voice/speech";
import { BrowserRecorder, ServerSpeech, serverTranscribe } from "../voice/server-speech";
import { AppVoice } from "../voice/twi-voice";
import { cleanName, loadProfile } from "../onboarding/flow";
import { handleWords, type AssistOutcome } from "./assist";
import { isEcho } from "../voice/session";
import { looksEnglish } from "../voice/smalltalk";
import { LIVE } from "../live";
import { christmasSeason, festiveWanted, openingDueToday } from "../festive/christmas";
import { ChristmasOpening } from "../festive/ChristmasOpening";
import { CardSparkles, Glow } from "./Glow";
import { playSparkle } from "./sparkle";

type Native = { openApp?(ask: string): void; closeAssist?(): void };
const native = () => (window as unknown as { VFNative?: Native }).VFNative;

/** Into the full app, with the words for it to check and confirm. */
export function openApp(ask = ""): void {
  const n = native();
  if (n?.openApp) return n.openApp(ask);
  window.location.href = ask ? `/?ask=${encodeURIComponent(ask)}` : "/";
}
function close(): void {
  // Announced on the page too (the Android app closes the pop-up; a browser test can see it).
  window.dispatchEvent(new Event("vf-assist-close"));
  native()?.closeAssist?.();
}

type Phase = "listening" | "thinking" | "done" | "idle";
const WORDS = {
  en: { listening: "Listening", speaking: "Speaking", help: ["How can I ", "help"], thinking: "Thinking…", tap: "Tap the mic and talk", open: "Open the app", cont: "Continue in the app", money: "I'll open the app so you can check it and finish. You type your PIN on your network's own screen.", signIn: "Open the app once to sign in, then hold the power button to talk to me.", consent: "Open the app once to turn on voice, then hold the power button to talk to me.", noHear: "I didn't hear anything. Tap the mic and try again.", connecting: "Connecting to Twi listening… one moment.", micDenied: "The microphone isn't allowed. Open the app once and allow the microphone.", twiFailed: "Twi listening didn't work just now. Tap the mic to try again, or tap EN." },
  tw: { listening: "Meretie", speaking: "Merekasa", help: ["Mɛboa wo ", "dɛn"], thinking: "Merete ase…", tap: "Mia mic no na kasa", open: "Bue app no", cont: "Kɔ so wɔ app no mu", money: "Mɛbue app no ma woahwɛ na woawie. Wobɛkyerɛw wo PIN wɔ wo network screen no so.", signIn: "Bue app no prɛko na kɔ mu, na afei mia power button no kasa kyerɛ me.", consent: "Bue app no prɛko na ma kasa ho kwan, na afei mia power button no kasa kyerɛ me.", noHear: "Mante hwee. Mia mic no na san kasa.", connecting: "Merekɔ Twi tie no mu… twɛn kakra.", micDenied: "Mic no nni kwan. Bue app no prɛko na ma mic no kwan.", twiFailed: "Twi tie no anyɛ adwuma seesei. Mia mic no bio, anaa mia EN." },
};

export function AssistPopup() {
  // Which language it listens in: the app's (EN or TWI), switchable here too (saved for the app).
  const [lang, setLang] = useState<"en" | "tw">(() => (localStorage.getItem("lang") === "tw" ? "tw" : "en"));
  const langRef = useRef(lang);
  const turn = useRef(0);
  const pending = useRef<Promise<unknown> | null>(null);
  langRef.current = lang;
  const [shown, setShown] = useState<"en" | "tw">(lang);
  const w = WORDS[shown];
  // The real app needs its sign-in; the demo build has none.
  const signedIn = !LIVE || Boolean(localStorage.getItem("session"));
  const consent = hasVoiceConsent();
  const [phase, setPhase] = useState<Phase>("idle");
  const [heard, setHeard] = useState("");
  const [outcome, setOutcome] = useState<AssistOutcome | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const history = useRef<ChatTurn[]>([]);
  const [assistant] = useState(() => new ApiTextAssistant(new ApiClient()));
  const [voice] = useState(() => new AppVoice());
  const english = useRef<SpeechInput>(new BrowserSpeech());
  /** Whether the server said if Twi listening is on (until then, Twi waits; it never uses the English recogniser). */
  const twiKnown = useRef(false);
  const statusReady = useRef<Promise<void>>(Promise.resolve());
  const twi = useRef<SpeechInput | null>(null);
  const started = useRef(false);
  const listening = useRef(false);
  /** The answer being read aloud (null when quiet). */
  const speakingNow = useRef<string | null>(null);
  const [speaking, setSpeaking] = useState(false);
  /**
   * Christmas: the opening plays the first time the power button opens the pop-up each day; every
   * other time the mic opens at once (the carol before each request kept people from talking).
   */
  const [opening, setOpening] = useState(() => {
    if (!festiveWanted()) return false;
    const asked = new URLSearchParams(location.search).get("festive") === "1";
    return asked || openingDueToday(new Date(), localStorage, "christmasOpeningPopup");
  });
  const begin = useRef<() => void>(() => {});
  /** The card appears with its sparkle (and, out of the Christmas opening, a soft chord); then the mic opens. */
  const appear = (afterOpening = false) => {
    const wait = playSparkle(!afterOpening);
    setTimeout(() => begin.current(), wait);
  };

  useEffect(() => {
    document.documentElement.style.background = "transparent";
    document.body.style.background = "transparent";
    // Asked again until the server answers: the free server can take a while to wake (or be restarting).
    const status = (async () => {
      for (let i = 0; i < 20; i++) {
        try {
          const a = await new ApiClient().call<{ twi?: boolean; twiVoice?: boolean; englishVoice?: boolean }>("GET", "/speech/status");
          if (a.ok) {
            voice.twiOn = a.body.twiVoice === true;
            voice.englishOn = a.body.englishVoice === true;
            if (a.body.twi === true) twi.current = new ServerSpeech(new BrowserRecorder(), serverTranscribe());
            twiKnown.current = true;
            return;
          }
        } catch {
          /* not awake yet */
        }
        await new Promise((r) => setTimeout(r, 2000));
      }
    })();
    statusReady.current = status;
    // Once per opening (React's development mode runs this twice). In Twi, wait (briefly) to know
    // whether Twi listening is on, or the first words would go to the English recogniser.
    if (signedIn && consent && !started.current) {
      started.current = true;
      begin.current = () => {
        if (langRef.current === "tw") void listen();
        else void listen();
      };
      if (!opening) appear();
    }
    return () => voice.stop();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const say = (text: string, language: "en" | "tw", then?: () => void) => {
    if (localStorage.getItem("voiceReplies") === "muted") return then?.();
    setSpeaking(true);
    const after = () => {
      setSpeaking(false);
      then?.();
    };
    if (language === "tw" && !looksEnglish(text)) {
      if (!voice.speakIn(text, "tw", after)) after();
    } else voice.speak(text, after);
  };

  /**
   * Listen for one request. `echo`: the reply being read aloud right now (talking over it): its own
   * words heard back are ignored, real words stop the voice at once, and silence just waits for
   * the reply to end (then it listens again by itself).
   */
  async function listen(echo: string | null = null, auto = false) {
    if (listening.current) return;
    listening.current = true;
    // A newer listen (e.g. after switching EN | TWI) makes this one's late answer stale.
    const mine = ++turn.current;
    if (!echo) voice.stop();
    setNote(null);
    // The last words stay on screen until new ones are heard.
    if (!echo && !auto) setHeard("");
    setPhase("listening");
    // Twi: wait for the server to say whether Twi listening (Khaya) is on, instead of using the
    // phone's recogniser before it answers (the free server can take a while to wake).
    if (langRef.current === "tw" && !twi.current && !twiKnown.current) {
      setNote(WORDS.tw.connecting);
      await statusReady.current;
      if (mine !== turn.current) return;
      setNote(null);
    }
    const input = langRef.current === "tw" && twi.current ? twi.current : english.current;
    let cut = false;
    const heardNow = input.listen((partial) => {
      if (mine !== turn.current) return;
      if (echo && isEcho(partial, echo)) return;
      if (echo && !cut) {
        cut = true;
        speakingNow.current = null;
        voice.stop();
      }
      setHeard(partial);
    });
    pending.current = heardNow;
    const result = await heardNow;
    if (mine !== turn.current) return;
    listening.current = false;
    if (echo && (!result.ok || isEcho(result.text, echo))) {
      // Nothing (or only its own voice) while it talked: listen again when the reply ends.
      setPhase("done");
      if (speakingNow.current === null && !cut) void listen(null, true);
      return;
    }
    if (!result.ok) {
      setPhase("idle");
      // Listening again by itself after an answer and nothing came: just stop (the mic is a tap away).
      if (result.error !== "aborted" && !auto) {
        const w = WORDS[langRef.current];
        setNote(result.error === "not_allowed" ? w.micDenied : langRef.current === "tw" && (result.error === "service" || result.error === "failed") ? w.twiFailed : w.noHear);
      }
      return;
    }
    setOutcome(null);
    setHeard(result.text);
    setPhase("thinking");
    const name = cleanName(loadProfile()?.name ?? "") || null;
    const out = await handleWords(result.text, assistant, history.current, name);
    if (out.kind === "close") return close();
    // "Open the app": straight into the full app, nothing to tap.
    if (out.kind === "open") return void (stopAll(), openApp());
    setOutcome(out);
    setShown(out.language);
    setPhase("done");
    if (out.kind === "answer") {
      history.current = [...history.current, { from: "user" as const, text: result.text }, { from: "assistant" as const, text: out.text }].slice(-6);
      // Hands-free: the mic stays on while it answers (English: talk over it), and after.
      speakingNow.current = out.text;
      say(out.text, out.language, () => {
        speakingNow.current = null;
        if (!listening.current) void listen(null, true);
      });
      if (langRef.current === "en" && out.language === "en" && localStorage.getItem("voiceReplies") !== "muted") void listen(out.text);
    } else {
      say(WORDS[out.language].money, out.language);
    }
  }

  const stopAll = () => {
    speakingNow.current = null;
    setSpeaking(false);
    english.current.stop();
    twi.current?.stop();
    voice.stop();
  };

  const status = phase === "listening" ? w.listening : phase === "thinking" ? w.thinking : speaking ? w.speaking : null;
  const live = phase === "listening" || phase === "thinking" || speaking;
  const quick = (en: string, tw: string, ask: { en: string; tw: string }) => (
    <button type="button" className="lux-chip min-h-10 rounded-full px-3.5 text-[13px]" onClick={() => (stopAll(), openApp(shown === "tw" ? ask.tw : ask.en))}>
      {shown === "tw" ? tw : en}
    </button>
  );

  return (
    <div className="fixed inset-0 flex items-end justify-center bg-gradient-to-b from-transparent to-[rgba(5,7,24,0.45)]" onClick={() => (stopAll(), close())}>
      {opening && (
        <ChristmasOpening
          language={lang}
          onDone={() => {
            setOpening(false);
            appear(true);
          }}
        />
      )}
      <section
        role="dialog"
        aria-label="Voice Finance"
        hidden={opening}
        className="lux-card lux-rise m-2.5 mb-3.5 w-full max-w-md rounded-[30px] p-5 pb-4"
        onClick={(e) => e.stopPropagation()}
      >
        <CardSparkles />
        <header className="flex items-center gap-2.5 text-[11px] tracking-[0.2em] text-[rgba(244,242,236,0.6)] uppercase">
          <span aria-hidden className={`h-1.5 w-1.5 rounded-full bg-[#8ff0cf] ${live ? "shadow-[0_0_8px_#8ff0cf]" : "opacity-50"}`} />
          <span className="min-w-0 truncate">Voice Finance{status ? ` · ${status}` : ""}</span>
          <span className="ml-auto flex shrink-0 items-center gap-2">
            {christmasSeason() && <span className="text-[#f3d38f]">✦</span>}
            <span role="group" aria-label="Language" className="lux-chip flex rounded-full p-0.5 text-[11px] tracking-[0.08em]">
              {(["en", "tw"] as const).map((l) => (
                <button
                  key={l}
                  type="button"
                  aria-pressed={lang === l}
                  data-testid={`popup-lang-${l}`}
                  className={`min-h-8 rounded-full px-2.5 ${lang === l ? "lux-main font-semibold" : ""}`}
                  onClick={() => {
                    if (lang === l) return;
                    localStorage.setItem("lang", l);
                    langRef.current = l;
                    setLang(l);
                    setShown(l);
                    // Listen again, now in that language.
                    // Stop the old language's listening, wait until it has let go of the mic, then
                    // listen in the new one. Its late answer is ignored (turn).
                    const old = pending.current;
                    stopAll();
                    turn.current++;
                    listening.current = false;
                    setPhase("idle");
                    void Promise.race([old ?? Promise.resolve(), new Promise((r) => setTimeout(r, 1500))])
                      .then(() => new Promise((r) => setTimeout(r, 200)))
                      .then(() => void listen());
                  }}
                >
                  {l === "en" ? "EN" : "TWI"}
                </button>
              ))}
            </span>
          </span>
        </header>

        {!signedIn || !consent ? (
          <>
            <div className="mt-4 flex items-center gap-4">
              <Glow size={52} live={false} />
              <p className="text-[15px] leading-snug text-[rgba(244,242,236,0.85)]">{!signedIn ? w.signIn : w.consent}</p>
            </div>
            <button type="button" className="lux-main mt-4 min-h-11 rounded-full px-5 text-[14px] font-semibold" onClick={() => openApp()}>
              {w.open}
            </button>
          </>
        ) : (
          <>
            <div className="mt-4 flex items-center gap-4">
              <Glow size={heard || outcome ? 48 : 68} live={live} />
              <div className="min-w-0">
                {heard ? (
                  <p className="font-display text-[22px] leading-snug italic">“{heard}”</p>
                ) : (
                  <p className="font-display text-[28px] leading-tight">
                    {phase === "idle" ? w.tap : <>{w.help[0]}<em className="text-[#8ff0cf]">{w.help[1]}</em>?</>}
                  </p>
                )}
                {phase === "listening" && (
                  <div aria-hidden className="lux-wave mt-2 flex h-[22px] items-center gap-1">
                    {[8, 16, 22, 12, 20, 9, 18, 14, 6].map((h, i) => (
                      <i key={i} style={{ height: h, animationDelay: `${i * 80}ms` }} />
                    ))}
                  </div>
                )}
              </div>
            </div>
            {outcome?.kind === "answer" && <p className="mt-3 text-[15px] leading-relaxed text-[rgba(244,242,236,0.78)]" aria-live="polite">{outcome.text}</p>}
            {outcome?.kind === "handoff" && (
              <div className="mt-3">
                {outcome.summary && <b className="font-display block text-[30px] leading-tight font-normal">{outcome.summary}</b>}
                <p className="mt-1.5 text-[14.5px] leading-relaxed text-[rgba(244,242,236,0.72)]">{WORDS[outcome.language].money}</p>
                <button type="button" className="lux-main mt-3 min-h-11 rounded-full px-5 text-[14px] font-semibold" onClick={() => (stopAll(), openApp(outcome.words))}>
                  {WORDS[outcome.language].cont}
                </button>
              </div>
            )}
            {note && <p className="mt-3 text-[14.5px] text-[rgba(244,242,236,0.72)]">{note}</p>}
            <div className="mt-4 flex items-center justify-between gap-2">
              <div className="flex flex-wrap gap-2">
                {quick("Send money", "Soma sika", { en: "Send money", tw: "Mepɛ sɛ mesoma sika" })}
                {quick("Buy data", "Tɔ data", { en: "Buy data", tw: "Tɔ data" })}
              </div>
              <button
                type="button"
                aria-label={phase === "listening" ? "Stop" : w.tap}
                className={`flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-full ${phase === "listening" ? "bg-[#e5484d] text-white" : "lux-main"}`}
                onClick={() => (phase === "listening" ? (stopAll(), setPhase("idle")) : void listen())}
              >
                <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden fill="currentColor">
                  <path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-2z" />
                </svg>
              </button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
