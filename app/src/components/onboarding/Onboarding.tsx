import { DemoBadge } from "../DemoBadge";
import { LIVE } from "../../live";
import { useEffect, useState } from "react";
import { ArrowLeft, Check, CircleCheck, Contact, HandHeart, Languages, LayoutGrid, MessageSquareText, Mic, ShieldCheck, Smartphone, Square, Users, Volume2, type LucideIcon } from "lucide-react";
import { formatPhone, type GhanaPhone } from "../../../../src/phone.js";
import type { Language, Strings } from "../../i18n";
import { giveVoiceConsent, withdrawVoiceConsent } from "../../voice/speech";
import {
  AVAILABLE_MODES,
  cleanName,
  nextStep,
  parsePhone,
  previousStep,
  saveProfile,
  type Mode,
  type Profile,
  type Step,
} from "../../onboarding/flow";
import { LocalSignIn, type SignInBackend } from "../../onboarding/sign-in";
import { stepScript } from "../../onboarding/spoken";
import { ICON } from "../icon";

type Props = {
  t: Strings;
  language: Language;
  onLanguageChange: (language: Language) => void;
  onDone: (profile: Profile) => void;
  /** Where the code is made and checked: this device (demo) or the dev API server. */
  signIn?: SignInBackend;
  /** Phase 5 low-literacy onboarding: the phone's own voice reads the steps aloud. */
  voice?: OnboardingVoice;
  /** The layout chosen at the end: simple (big buttons) or full. */
  onLook?: (simple: boolean) => void;
};

export type OnboardingVoice = {
  canSpeak(language: Language): boolean;
  /** False if there's no voice for the language (then nothing is said). */
  speakIn(text: string, language: Language): boolean;
  stop(): void;
};

/** A picture for each step, so the screen can be recognised without reading. */
const STEP_ICON: Record<Step, LucideIcon> = {
  welcome: HandHeart,
  language: Languages,
  phone: Smartphone,
  code: MessageSquareText,
  mode: Users,
  privacy: ShieldCheck,
  permissions: Mic,
  done: CircleCheck,
};

const COUNTED: readonly Step[] = ["language", "phone", "code", "mode", "privacy", "permissions"];

const primary =
  "min-h-12 w-full rounded-2xl bg-brand text-base font-medium text-hero-text hover:opacity-90 disabled:opacity-40 dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const field =
  "mt-1 min-h-12 w-full rounded-2xl glass px-4 text-base focus-visible:outline-2 focus-visible:outline-accent";

export function Onboarding({ t, language, onLanguageChange, onDone, signIn: given, voice, onLook }: Props) {
  const [fallback] = useState(() => new LocalSignIn());
  const signIn: SignInBackend = given ?? fallback;
  const o = t.onboarding;
  const [step, setStep] = useState<Step>("welcome");
  const [phoneInput, setPhoneInput] = useState("");
  const [phoneError, setPhoneError] = useState(false);
  /** Once a code was sent: the code to show (test servers only), or null when it went by SMS. */
  const [pending, setPending] = useState<{ code: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [phone, setPhone] = useState<GhanaPhone | null>(null);
  const [codeInput, setCodeInput] = useState("");
  const [codeError, setCodeError] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("individual");
  const [name, setName] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [mic, setMic] = useState<boolean | null>(null);
  const [contacts, setContacts] = useState<boolean | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);

  const [readAloud, setReadAloud] = useState(false);
  const [look, setLook] = useState<"simple" | "full">("full");

  const go = (next: Step) => setStep(next);
  const position = COUNTED.indexOf(step);
  const canSpeak = voice?.canSpeak(language) ?? false;
  /** Read the step aloud; on the phone step, the number typed so far is read back. */
  const say = (which: Step = step) => {
    const typed = parsePhone(phoneInput);
    voice?.speakIn(
      stepScript(which, language, { typedPhone: which === "phone" ? (typed ? formatPhone(typed) : phoneInput.trim() || null) : null, sentTo: phone ? formatPhone(phone) : null, mode }),
      language,
    );
  };
  // "Read this to me": each new step is read as it opens. Leaving sign-up stops the voice.
  useEffect(() => {
    if (readAloud) say(step);
  }, [step, readAloud, language]);
  useEffect(() => () => voice?.stop(), [voice]);
  // Chrome on Android: the SMS ends with "@<this site> #123456", so the browser offers to fill the
  // code in with one tap (the person still taps Continue). iPhones suggest it above the keyboard.
  useEffect(() => {
    if (step !== "code" || !("OTPCredential" in window)) return;
    const stop = new AbortController();
    const otp = { otp: { transport: ["sms"] }, signal: stop.signal } as CredentialRequestOptions;
    navigator.credentials
      .get(otp)
      .then((c) => {
        const code = (c as (Credential & { code?: string }) | null)?.code ?? "";
        if (/^\d{6}$/.test(code)) setCodeInput(code);
      })
      .catch(() => {}); // closed, refused or timed out: the person types the code
    return () => stop.abort();
  }, [step]);
  const Icon = STEP_ICON[step];
  const listen = voice && (
    <ListenRow canSpeak={canSpeak} t={t} onListen={() => say()} onStop={() => voice.stop()} />
  );

  const sendCode = async () => {
    const parsed = parsePhone(phoneInput);
    if (!parsed) return setPhoneError(true);
    setPhoneError(false);
    setBusy(true);
    const sent = await signIn.sendCode(parsed);
    setBusy(false);
    if (!sent.ok) return setCodeError(sent.error === "not_invited" ? o.notInvited : sent.error === "sms_failed" ? o.smsFailed : sent.message);
    setPhone(parsed);
    setPending({ code: sent.demoCode });
    setCodeInput("");
    setCodeError(null);
    go("code");
  };

  const verify = async () => {
    if (!pending || !phone) return;
    setBusy(true);
    const checked = await signIn.verify(phone, codeInput, language);
    setBusy(false);
    if (checked.ok) return go("mode");
    const r = checked.result;
    setCodeError(r === "wrong" ? o.codeWrong : r === "expired" ? o.codeExpired : r === "too_many_attempts" ? o.codeLocked : (checked.message ?? o.codeWrong));
  };

  const finish = () => {
    if (!phone) return;
    const saved: Profile = {
      phone: phone.e164,
      language,
      mode,
      agreedAt: new Date().toISOString(),
      contactsAllowed: contacts === true,
      microphoneAllowed: mic === true,
      ...(cleanName(name) ? { name: cleanName(name)! } : {}),
    };
    saveProfile(saved);
    setProfile(saved);
    go("done");
  };

  return (
    <div className="flex h-full flex-col bg-canvas">
      <header className="flex min-h-14 items-center gap-2 px-3 pt-3">
        {step !== "welcome" && step !== "done" ? (
          <button
            type="button"
            onClick={() => go(previousStep(step))}
            aria-label={o.back}
            className="grid size-12 place-items-center rounded-full hover:bg-line/60 focus-visible:outline-2 focus-visible:outline-accent"
          >
            <ArrowLeft {...ICON} size={22} />
          </button>
        ) : (
          <span className="size-12" />
        )}
        {/* Progress as dots (seen without reading); the words are for screen readers. */}
        <div className="flex flex-1 items-center justify-center gap-1.5">
          {position >= 0 && (
            <>
              <span className="sr-only">{o.step(position + 1, COUNTED.length)}</span>
              {COUNTED.map((s, i) => (
                <span key={s} aria-hidden="true" className={`h-2 rounded-full ${i === position ? "w-6 bg-brand dark:bg-accent" : i < position ? "w-2 bg-brand/60 dark:bg-accent/60" : "w-2 bg-line"}`} />
              ))}
            </>
          )}
        </div>
        <DemoBadge label={t.demoMode} className="mr-2" />
      </header>

      <main className="flex flex-1 flex-col overflow-y-auto px-6 pt-4 pb-6">
        {step !== "done" && (
          <span aria-hidden="true" className="mb-4 grid size-16 shrink-0 place-items-center rounded-full bg-accent/15 text-brand dark:text-accent">
            <Icon {...ICON} size={32} />
          </span>
        )}
        {step === "welcome" && (
          <>
            <h1 className="mt-2 text-3xl font-semibold tracking-[-0.02em]">{o.welcomeTitle}</h1>
            {voice &&
              (canSpeak ? (
                <button
                  type="button"
                  aria-pressed={readAloud}
                  onClick={() => {
                    if (readAloud) voice.stop();
                    setReadAloud(!readAloud);
                  }}
                  className={`mt-4 flex min-h-16 w-full items-center gap-3 rounded-2xl border-2 px-4 py-3 text-left ${readAloud ? "border-accent bg-accent/15" : "border-line bg-surface"}`}
                >
                  <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-full bg-brand text-hero-text dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]">
                    <Volume2 {...ICON} size={24} />
                  </span>
                  <span className="flex-1">
                    <span className="block text-lg font-semibold">{o.readToMe}</span>
                    <span className="block text-sm text-muted">{o.readToMeHelp}</span>
                  </span>
                  {readAloud && <Check {...ICON} size={22} />}
                </button>
              ) : (
                <p className="mt-4 rounded-2xl glass p-3 text-sm text-muted">{o.cantSpeak}</p>
              ))}
            <p className="mt-4 text-base leading-[1.5] text-muted">{LIVE ? o.welcomeBodyLive : o.welcomeBody}</p>
            <ul className="mt-6 space-y-3">
              {o.welcomePoints.map((point) => (
                <li key={point} className="flex gap-3">
                  <ShieldCheck {...ICON} size={20} className="mt-0.5 shrink-0 text-success" />
                  <span>{point}</span>
                </li>
              ))}
            </ul>
            {!LIVE && <p className="mt-6 text-xs text-muted">{o.demo}</p>}
            <div className="mt-auto pt-6">
              <button type="button" className={primary} onClick={() => go("language")}>
                {o.start}
              </button>
            </div>
          </>
        )}

        {step === "language" && (
          <>
            <h1 className="text-2xl font-semibold">{o.languageTitle}</h1>
            {listen}
            <p className="mt-2 text-muted">{o.languageBody}</p>
            <div className="mt-6 grid gap-3" role="radiogroup" aria-label={o.languageTitle}>
              {(["en", "tw"] as const).map((lang) => (
                <button
                  key={lang}
                  type="button"
                  role="radio"
                  aria-checked={language === lang}
                  onClick={() => onLanguageChange(lang)}
                  className={`flex min-h-14 items-center justify-between rounded-2xl border px-4 text-left text-lg font-medium ${
                    language === lang ? "border-accent bg-accent/10" : "border-line bg-surface"
                  }`}
                >
                  {lang === "en" ? "English" : "Twi"}
                  {language === lang && <Check {...ICON} size={20} />}
                </button>
              ))}
            </div>
            <div className="mt-auto pt-6">
              <button type="button" className={primary} onClick={() => go(nextStep("language"))}>
                {o.next}
              </button>
            </div>
          </>
        )}

        {step === "phone" && (
          <form
            className="flex flex-1 flex-col"
            onSubmit={(e) => {
              e.preventDefault();
              void sendCode();
            }}
          >
            <h1 className="text-2xl font-semibold">{o.phoneTitle}</h1>
            {listen}
            <p className="mt-2 text-muted">{o.phoneBody}</p>
            <label htmlFor="onboarding-phone" className="mt-6 block text-sm font-medium">
              {o.phoneLabel}
            </label>
            <input
              id="onboarding-phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              value={phoneInput}
              onChange={(e) => setPhoneInput(e.target.value)}
              placeholder="024 412 3456"
              aria-invalid={phoneError}
              aria-describedby={phoneError ? "onboarding-phone-error" : undefined}
              className={field}
            />
            {phoneError && (
              <p id="onboarding-phone-error" className="mt-2 text-sm text-error" role="alert">
                {o.phoneInvalid}
              </p>
            )}
            {!phoneError && codeError && (
              <p className="mt-2 text-sm text-error" role="alert">
                {codeError}
              </p>
            )}
            <div className="mt-auto pt-6">
              <button type="submit" className={primary} disabled={phoneInput.trim() === "" || busy}>
                {o.sendCode}
              </button>
            </div>
          </form>
        )}

        {step === "code" && pending && phone && (
          <form
            className="flex flex-1 flex-col"
            onSubmit={(e) => {
              e.preventDefault();
              void verify();
            }}
          >
            <h1 className="text-2xl font-semibold">{o.codeTitle}</h1>
            {listen}
            <p className="mt-2 text-muted">{LIVE && pending.code !== null ? o.codeShownBody : o.codeBody(formatPhone(phone))}</p>
            {pending.code !== null && (
              <p className="mt-4 rounded-2xl border border-dashed border-warning/50 bg-warning/5 p-3 text-sm" role="status">
                {LIVE ? o.codeShown(pending.code) : o.codeDemo(pending.code)}
              </p>
            )}
            <label htmlFor="onboarding-code" className="mt-6 block text-sm font-medium">
              {o.codeLabel}
            </label>
            <input
              id="onboarding-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value.replace(/\D/g, ""))}
              aria-invalid={codeError !== null}
              aria-describedby="onboarding-code-note"
              className={`${field} money tracking-[0.3em]`}
            />
            {codeError && (
              <p className="mt-2 text-sm text-error" role="alert">
                {codeError}
              </p>
            )}
            <p id="onboarding-code-note" className="mt-3 flex gap-2 text-sm text-muted">
              <ShieldCheck {...ICON} size={18} className="mt-0.5 shrink-0" />
              {o.codeNote}
            </p>
            <button type="button" onClick={() => void sendCode()} className="mt-4 self-start text-sm font-medium underline underline-offset-2">
              {o.resend}
            </button>
            <div className="mt-auto pt-6">
              <button type="submit" className={primary} disabled={codeInput.length !== 6 || busy}>
                {o.verify}
              </button>
            </div>
          </form>
        )}

        {step === "mode" && (
          <>
            <label htmlFor="onboarding-name" className="text-2xl font-semibold">
              {o.nameTitle}
            </label>
            <p className="mt-1 text-sm text-muted">{o.nameHelp}</p>
            <input
              id="onboarding-name"
              type="text"
              autoComplete="given-name"
              maxLength={40}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={o.namePlaceholder}
              className="mt-3 min-h-12 w-full rounded-2xl border border-line bg-surface px-4 text-base focus-visible:outline-2 focus-visible:outline-accent"
            />
            {name.trim() !== "" && !cleanName(name) && <p className="mt-1 text-sm text-error">{o.nameInvalid}</p>}
            {/* Real mode is personal only: no choice of mode. */}
            {!LIVE && <h2 className="mt-8 text-xl font-semibold">{o.modeTitle}</h2>}
            {listen}
            {!LIVE && <div className="mt-6 grid gap-3" role="radiogroup" aria-label={o.modeTitle}>
              {(["individual", "agent", "business"] as const).map((m) => {
                const available = AVAILABLE_MODES.includes(m);
                const [title, body] = o.modes[m];
                return (
                  <button
                    key={m}
                    type="button"
                    role="radio"
                    aria-checked={mode === m}
                    disabled={!available}
                    onClick={() => setMode(m)}
                    className={`rounded-2xl border px-4 py-3 text-left disabled:opacity-50 ${
                      mode === m ? "border-accent bg-accent/10" : "border-line bg-surface"
                    }`}
                  >
                    <span className="flex items-center justify-between font-medium">
                      {title}
                      {mode === m && <Check {...ICON} size={20} />}
                    </span>
                    <span className="mt-1 block text-sm text-muted">{body}</span>
                  </button>
                );
              })}
            </div>}
            <div className="mt-auto pt-6">
              <button type="button" className={primary} disabled={name.trim() !== "" && !cleanName(name)} onClick={() => go("privacy")}>
                {o.next}
              </button>
            </div>
          </>
        )}

        {step === "privacy" && (
          <>
            <h1 className="text-2xl font-semibold">{o.privacyTitle}</h1>
            {listen}
            <ul className="mt-4 space-y-3">
              {o.privacyPoints.map((point) => (
                <li key={point} className="flex gap-3">
                  <ShieldCheck {...ICON} size={20} className="mt-0.5 shrink-0 text-success" />
                  <span>{point}</span>
                </li>
              ))}
            </ul>
            <p className="mt-4 rounded-2xl border border-dashed border-warning/50 p-3 text-sm text-muted">{LIVE ? o.privacyDraftLive : o.privacyDraft}</p>
            <label className="mt-6 flex min-h-12 items-start gap-3">
              <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-1 size-5 accent-[#171C46]" />
              <span>{o.agree}</span>
            </label>
            <div className="mt-auto pt-6">
              <button type="button" className={primary} disabled={!agreed} onClick={() => go("permissions")}>
                {o.next}
              </button>
            </div>
          </>
        )}

        {step === "permissions" && (
          <>
            <h1 className="text-2xl font-semibold">{o.permissionsTitle}</h1>
            {listen}
            <p className="mt-2 text-muted">{o.permissionsBody}</p>
            <Permission
              icon={<Mic {...ICON} size={20} />}
              title={o.micTitle}
              body={o.micBody}
              value={mic}
              t={t}
              onChange={(allow) => {
                if (allow) giveVoiceConsent();
                else withdrawVoiceConsent();
                setMic(allow);
              }}
            />
            {!LIVE && <Permission icon={<Contact {...ICON} size={20} />} title={o.contactsTitle} body={o.contactsBody} value={contacts} t={t} onChange={setContacts} />}
            <div className="mt-auto pt-6">
              <button type="button" className={primary} onClick={finish}>
                {o.finish}
              </button>
            </div>
          </>
        )}

        {step === "done" && profile && (
          <>
            <CircleCheck {...ICON} size={48} className="mt-10 text-success" />
            <h1 className="mt-4 text-2xl font-semibold">{o.doneTitle}</h1>
            {listen}
            <p className="mt-2 text-muted">{LIVE ? o.doneBodyLive : o.doneBody}</p>
            {onLook && (
              <>
                <h2 className="mt-6 font-semibold" id="look-title">
                  {o.lookTitle}
                </h2>
                <div className="mt-3 grid grid-cols-2 gap-3" role="radiogroup" aria-labelledby="look-title">
                  {(["simple", "full"] as const).map((l) => {
                    const [title, body] = LIVE && l === "simple" ? o.lookSimpleLive : o.looks[l];
                    const Picture = l === "simple" ? Square : LayoutGrid;
                    return (
                      <button
                        key={l}
                        type="button"
                        role="radio"
                        aria-checked={look === l}
                        onClick={() => setLook(l)}
                        className={`flex flex-col items-center rounded-2xl border-2 p-3 text-center ${look === l ? "border-accent bg-accent/10" : "border-line bg-surface"}`}
                      >
                        <Picture {...ICON} size={40} className="text-brand dark:text-accent" />
                        <span className="mt-2 text-lg font-semibold">{title}</span>
                        <span className="mt-1 text-xs text-muted">{body}</span>
                      </button>
                    );
                  })}
                </div>
                <p className="mt-2 text-xs text-muted">{o.lookLater}</p>
              </>
            )}
            <div className="mt-auto pt-6">
              <button
                type="button"
                className={primary}
                onClick={() => {
                  voice?.stop();
                  onLook?.(look === "simple");
                  onDone(profile);
                }}
              >
                {o.open}
              </button>
            </div>
          </>
        )}
      </main>
    </div>
  );
}

function Permission(props: { icon: React.ReactNode; title: string; body: string; value: boolean | null; t: Strings; onChange: (allow: boolean) => void }) {
  const o = props.t.onboarding;
  return (
    <section className="mt-5 rounded-2xl glass p-4">
      <h2 className="flex items-center gap-2 font-semibold">
        {props.icon}
        {props.title}
      </h2>
      <p className="mt-1 text-sm leading-[1.45] text-muted">{props.body}</p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button
          type="button"
          aria-pressed={props.value === false}
          onClick={() => props.onChange(false)}
          className={`min-h-11 rounded-xl border text-sm font-medium ${props.value === false ? "border-ink" : "border-line"}`}
        >
          {o.notNow}
        </button>
        <button
          type="button"
          aria-pressed={props.value === true}
          onClick={() => props.onChange(true)}
          className={`min-h-11 rounded-xl border text-sm font-medium ${props.value === true ? "border-accent bg-accent/15" : "border-line"}`}
        >
          {props.value === true ? o.allowed : o.allow}
        </button>
      </div>
    </section>
  );
}

/** Listen to this step, or stop. Nothing when the phone has no voice (the welcome step says so once). */
function ListenRow({ canSpeak, t, onListen, onStop }: { canSpeak: boolean; t: Strings; onListen: () => void; onStop: () => void }) {
  const o = t.onboarding;
  if (!canSpeak) return null;
  return (
    <div className="mt-3 flex gap-2">
      <button
        type="button"
        onClick={onListen}
        className="flex min-h-12 items-center gap-2 rounded-full border-2 border-accent bg-accent/10 px-4 font-semibold focus-visible:outline-2 focus-visible:outline-accent"
      >
        <Volume2 {...ICON} size={22} />
        {o.listen}
      </button>
      <button type="button" onClick={onStop} className="min-h-12 rounded-full border border-line px-4 text-sm font-medium focus-visible:outline-2 focus-visible:outline-accent">
        {o.stopListening}
      </button>
    </div>
  );
}
