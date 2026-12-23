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

type Native = { openApp?(ask: string): void; closeAssist?(): void };
const native = () => (window as unknown as { VFNative?: Native }).VFNative;

/** Into the full app, with the words for it to check and confirm. */
export function openApp(ask = ""): void {
  const n = native();
  if (n?.openApp) return n.openApp(ask);
  window.location.href = ask ? `/?ask=${encodeURIComponent(ask)}` : "/";
}
function close(): void {
  native()?.closeAssist?.();
}

type Phase = "listening" | "thinking" | "done" | "idle";
const WORDS = {
  en: { listening: "Listening (English or Twi)", thinking: "Thinking…", tap: "Tap the mic and talk", open: "Open the app", cont: "Continue in the app", money: "I'll open the app so you can check it and finish. You type your PIN on your network's own screen.", signIn: "Open the app once to sign in, then hold the power button to talk to me.", consent: "Open the app once to turn on voice, then hold the power button to talk to me.", noHear: "I didn't hear anything. Tap the mic and try again." },
  tw: { listening: "Mete (Borɔfo anaa Twi)", thinking: "Merete ase…", tap: "Mia mic no na kasa", open: "Bue app no", cont: "Kɔ so wɔ app no mu", money: "Mɛbue app no ma woahwɛ na woawie. Wobɛkyerɛw wo PIN wɔ wo network screen no so.", signIn: "Bue app no prɛko na kɔ mu, na afei mia power button no kasa kyerɛ me.", consent: "Bue app no prɛko na ma kasa ho kwan, na afei mia power button no kasa kyerɛ me.", noHear: "Mante hwee. Mia mic no na san kasa." },
};

export function AssistPopup() {
  const lang: "en" | "tw" = localStorage.getItem("lang") === "tw" ? "tw" : "en";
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
  const twi = useRef<SpeechInput | null>(null);
  const started = useRef(false);
  const listening = useRef(false);
  /** The answer being read aloud (null when quiet). */
  const speakingNow = useRef<string | null>(null);

  useEffect(() => {
    document.documentElement.style.background = "transparent";
    document.body.style.background = "transparent";
    const status = new ApiClient().call<{ twi?: boolean; twiVoice?: boolean; englishVoice?: boolean }>("GET", "/speech/status").then((a) => {
      if (!a.ok) return;
      voice.twiOn = a.body.twiVoice === true;
      voice.englishOn = a.body.englishVoice === true;
      if (a.body.twi === true) twi.current = new ServerSpeech(new BrowserRecorder(), serverTranscribe());
    }, () => {});
    // Once per opening (React's development mode runs this twice). In Twi, wait (briefly) to know
    // whether Twi listening is on, or the first words would go to the English recogniser.
    if (signedIn && consent && !started.current) {
      started.current = true;
      if (lang === "tw") void Promise.race([status, new Promise((r) => setTimeout(r, 3000))]).then(() => listen());
      else void listen();
    }
    return () => voice.stop();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const say = (text: string, language: "en" | "tw", then?: () => void) => {
    if (localStorage.getItem("voiceReplies") === "muted") return then?.();
    if (language === "tw" && !looksEnglish(text)) {
      if (!voice.speakIn(text, "tw", then)) then?.();
    } else voice.speak(text, then);
  };

  /**
   * Listen for one request. `echo`: the reply being read aloud right now (talking over it): its own
   * words heard back are ignored, real words stop the voice at once, and silence just waits for
   * the reply to end (then it listens again by itself).
   */
  async function listen(echo: string | null = null, auto = false) {
    if (listening.current) return;
    listening.current = true;
    if (!echo) voice.stop();
    setNote(null);
    // The last words stay on screen until new ones are heard.
    if (!echo && !auto) setHeard("");
    setPhase("listening");
    // Twi listening (Khaya, through our server) when the app is set to Twi; the phone's otherwise.
    const input = lang === "tw" && twi.current ? twi.current : english.current;
    let cut = false;
    const result = await input.listen((partial) => {
      if (echo && isEcho(partial, echo)) return;
      if (echo && !cut) {
        cut = true;
        speakingNow.current = null;
        voice.stop();
      }
      setHeard(partial);
    });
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
      if (result.error !== "aborted" && !auto) setNote(WORDS[lang].noHear);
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
      if (lang === "en" && out.language === "en" && localStorage.getItem("voiceReplies") !== "muted") void listen(out.text);
    } else {
      say(WORDS[out.language].money, out.language);
    }
  }

  const stopAll = () => {
    speakingNow.current = null;
    english.current.stop();
    twi.current?.stop();
    voice.stop();
  };

  return (
    <div className="fixed inset-0 flex items-end justify-center" onClick={() => (stopAll(), close())}>
      <section
        role="dialog"
        aria-label="Voice Finance"
        className="m-2.5 mb-3.5 w-full max-w-md rounded-[28px] bg-white p-[18px] pb-4 text-slate-900 shadow-[0_-6px_24px_rgba(0,0,0,0.15)]"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-center gap-2.5 text-[13px] text-slate-600">
          <span aria-hidden className="h-[26px] w-[26px] rounded-full bg-gradient-to-br from-teal-700 to-amber-500" />
          <span>Voice Finance{phase === "listening" ? ` · ${w.listening}` : phase === "thinking" ? ` · ${w.thinking}` : ""}</span>
        </header>

        {!signedIn || !consent ? (
          <>
            <p className="mt-3.5 text-[16px] leading-snug text-slate-700">{!signedIn ? w.signIn : w.consent}</p>
            <button type="button" className="mt-3 rounded-full bg-teal-700 px-4 py-2.5 text-[14px] font-medium text-white" onClick={() => openApp()}>
              {w.open}
            </button>
          </>
        ) : (
          <>
            {phase === "listening" && (
              <div aria-hidden className="mt-3 flex h-[34px] items-center gap-[5px]">
                {[10, 24, 32, 18, 28, 12, 22].map((h, i) => (
                  <i key={i} className="block w-1.5 animate-pulse rounded-full bg-teal-700" style={{ height: h, animationDelay: `${i * 90}ms` }} />
                ))}
              </div>
            )}
            {heard && <p className="mt-3.5 mb-1.5 text-[19px] leading-snug">“{heard}”</p>}
            {outcome?.kind === "answer" && <p className="text-[16px] leading-relaxed text-slate-700" aria-live="polite">{outcome.text}</p>}
            {outcome?.kind === "handoff" && (
              <div className="mt-3 rounded-2xl border border-slate-200 p-3 text-[14px]">
                {outcome.summary && <b className="my-1 block text-[20px]">{outcome.summary}</b>}
                <p className="text-slate-700">{WORDS[outcome.language].money}</p>
                <button type="button" className="mt-2.5 rounded-full bg-teal-700 px-4 py-2.5 text-[14px] font-medium text-white" onClick={() => (stopAll(), openApp(outcome.words))}>
                  {WORDS[outcome.language].cont}
                </button>
              </div>
            )}
            {note && <p className="mt-3 text-[15px] text-slate-600">{note}</p>}
            {phase === "idle" && !note && !heard && <p className="mt-3 text-[15px] text-slate-600">{w.tap}</p>}
            <div className="mt-3 flex items-center justify-between gap-2">
              <div className="flex gap-2">
                <button type="button" className="rounded-2xl bg-slate-100 px-3 py-2 text-[13px] text-slate-700" onClick={() => (stopAll(), openApp(shown === "tw" ? "Mepɛ sɛ mesoma sika" : "Send money"))}>
                  {shown === "tw" ? "Soma sika" : "Send money"}
                </button>
                <button type="button" className="rounded-2xl bg-slate-100 px-3 py-2 text-[13px] text-slate-700" onClick={() => (stopAll(), openApp(shown === "tw" ? "Tɔ data" : "Buy data"))}>
                  {shown === "tw" ? "Tɔ data" : "Buy data"}
                </button>
              </div>
              <button
                type="button"
                aria-label={phase === "listening" ? "Stop" : w.tap}
                className={`flex h-[52px] w-[52px] items-center justify-center rounded-full text-white ${phase === "listening" ? "bg-red-600" : "bg-teal-700"}`}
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
