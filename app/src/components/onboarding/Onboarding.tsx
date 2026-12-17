import { useState } from "react";
import { ArrowLeft, Check, CircleCheck, Contact, Mic, ShieldCheck } from "lucide-react";
import { formatPhone, type GhanaPhone } from "../../../../src/phone.js";
import type { Language, Strings } from "../../i18n";
import { giveVoiceConsent, withdrawVoiceConsent } from "../../voice/speech";
import {
  AVAILABLE_MODES,
  nextStep,
  parsePhone,
  previousStep,
  saveProfile,
  type Mode,
  type Profile,
  type Step,
} from "../../onboarding/flow";
import { LocalSignIn, type SignInBackend } from "../../onboarding/sign-in";
import { ICON } from "../icon";

type Props = {
  t: Strings;
  language: Language;
  onLanguageChange: (language: Language) => void;
  onDone: (profile: Profile) => void;
  /** Where the code is made and checked: this device (demo) or the dev API server. */
  signIn?: SignInBackend;
};

const COUNTED: readonly Step[] = ["language", "phone", "code", "mode", "privacy", "permissions"];

const primary =
  "min-h-12 w-full rounded-2xl bg-brand text-base font-medium text-hero-text hover:opacity-90 disabled:opacity-40 dark:bg-accent dark:text-[#171C46] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const field =
  "mt-1 min-h-12 w-full rounded-2xl border border-line bg-surface px-4 text-base focus-visible:outline-2 focus-visible:outline-accent";

export function Onboarding({ t, language, onLanguageChange, onDone, signIn: given }: Props) {
  const [fallback] = useState(() => new LocalSignIn());
  const signIn: SignInBackend = given ?? fallback;
  const o = t.onboarding;
  const [step, setStep] = useState<Step>("welcome");
  const [phoneInput, setPhoneInput] = useState("");
  const [phoneError, setPhoneError] = useState(false);
  /** The code to show (demo: no SMS) once one was sent. */
  const [pending, setPending] = useState<{ code: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [phone, setPhone] = useState<GhanaPhone | null>(null);
  const [codeInput, setCodeInput] = useState("");
  const [codeError, setCodeError] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("individual");
  const [agreed, setAgreed] = useState(false);
  const [mic, setMic] = useState<boolean | null>(null);
  const [contacts, setContacts] = useState<boolean | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);

  const go = (next: Step) => setStep(next);
  const position = COUNTED.indexOf(step);

  const sendCode = async () => {
    const parsed = parsePhone(phoneInput);
    if (!parsed) return setPhoneError(true);
    setPhoneError(false);
    setBusy(true);
    const sent = await signIn.sendCode(parsed);
    setBusy(false);
    if (!sent.ok) return setCodeError(sent.message);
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
        <p className="flex-1 text-center text-xs text-muted">{position >= 0 ? o.step(position + 1, COUNTED.length) : ""}</p>
        <span className="mr-2 rounded-full border border-warning/40 px-2 py-0.5 text-[0.6875rem] font-semibold text-warning uppercase">{t.demoMode}</span>
      </header>

      <main className="flex flex-1 flex-col overflow-y-auto px-6 pt-4 pb-6">
        {step === "welcome" && (
          <>
            <h1 className="mt-6 text-3xl font-semibold tracking-[-0.02em]">{o.welcomeTitle}</h1>
            <p className="mt-3 text-base leading-[1.5] text-muted">{o.welcomeBody}</p>
            <ul className="mt-6 space-y-3">
              {o.welcomePoints.map((point) => (
                <li key={point} className="flex gap-3">
                  <ShieldCheck {...ICON} size={20} className="mt-0.5 shrink-0 text-success" />
                  <span>{point}</span>
                </li>
              ))}
            </ul>
            <p className="mt-6 text-xs text-muted">{o.demo}</p>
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
            <p className="mt-2 text-muted">{o.codeBody(formatPhone(phone))}</p>
            <p className="mt-4 rounded-2xl border border-dashed border-warning/50 bg-warning/5 p-3 text-sm" role="status">
              {o.codeDemo(pending.code)}
            </p>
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
            <h1 className="text-2xl font-semibold">{o.modeTitle}</h1>
            <div className="mt-6 grid gap-3" role="radiogroup" aria-label={o.modeTitle}>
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
            </div>
            <div className="mt-auto pt-6">
              <button type="button" className={primary} onClick={() => go("privacy")}>
                {o.next}
              </button>
            </div>
          </>
        )}

        {step === "privacy" && (
          <>
            <h1 className="text-2xl font-semibold">{o.privacyTitle}</h1>
            <ul className="mt-4 space-y-3">
              {o.privacyPoints.map((point) => (
                <li key={point} className="flex gap-3">
                  <ShieldCheck {...ICON} size={20} className="mt-0.5 shrink-0 text-success" />
                  <span>{point}</span>
                </li>
              ))}
            </ul>
            <p className="mt-4 rounded-2xl border border-dashed border-warning/50 p-3 text-sm text-muted">{o.privacyDraft}</p>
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
            <Permission icon={<Contact {...ICON} size={20} />} title={o.contactsTitle} body={o.contactsBody} value={contacts} t={t} onChange={setContacts} />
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
            <p className="mt-2 text-muted">{o.doneBody}</p>
            <div className="mt-auto pt-6">
              <button type="button" className={primary} onClick={() => onDone(profile)}>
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
    <section className="mt-5 rounded-2xl border border-line bg-surface p-4">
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
