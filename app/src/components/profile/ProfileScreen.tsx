import { LIVE } from "../../live";
import { DemoBadge } from "../DemoBadge";
import { useState, useSyncExternalStore } from "react";
import { ChevronRight, CircleX, LogOut, ShieldCheck, Trash2, UserRound } from "lucide-react";
import { maskPhone, normalizeGhanaPhone } from "../../../../src/phone.js";
import { TEXT_SIZES, type TextSize } from "../../accessibility";
import type { AccountsBackend } from "../../accounts/store";
import type { Language, Strings } from "../../i18n";
import type { Profile } from "../../onboarding/flow";
import { ICON } from "../icon";
import { setTapSounds, tapSoundsOn } from "../../feedback/tap";
import { setTalkOver, talkOverOn } from "../../voice/barge-in";
import { cleanName } from "../../onboarding/flow";
import { canBeAssistant, openAssistantSettings } from "../../native/bridge";

export type ProfileSettings = {
  language: Language;
  theme: "light" | "dark";
  hidden: boolean;
  voiceConsent: boolean;
  spokenReplies: boolean;
  textSize: TextSize;
  simpleMode: boolean;
  lowData: boolean;
};

type Props = {
  t: Strings;
  profile: Profile | null;
  settings: ProfileSettings;
  accounts: AccountsBackend;
  onLanguage: (language: Language) => void;
  onTheme: (theme: "light" | "dark") => void;
  onHidden: (hidden: boolean) => void;
  onVoiceConsent: (on: boolean) => void;
  onSpokenReplies: (on: boolean) => void;
  /** Change what the assistant calls the person ("" for none). */
  onName?: (name: string) => void;
  onTextSize: (size: TextSize) => void;
  onSimpleMode: (on: boolean) => void;
  onLowData: (on: boolean) => void;
  onContacts: (on: boolean) => void;
  onManageAccounts: () => void;
  onRecipients: () => void;
  /** Real mode: MTN, Telecel and AT side by side (components/networks). */
  onNetworks?: (() => void) | undefined;
  /** FRAUD-001: Safety and scams. */
  onSafety: () => void;
  /** Absent in real mode (agent mode needs the networks' agent service). */
  onAgentMode?: () => void;
  onBusinessMode?: (() => void) | undefined;
  onSignOut: () => void;
  onDeleteData: () => void;
  /** Signed-in devices (server sign-in only); null when signed in on this device only. */
  devices?: Array<{ id: string; device: string; current: boolean; lastSeenAt: string }> | null;
  onSignOutDevice?: (id: string) => void;
  /** Close the account on the server (signed in with a phone number only). */
  onCloseAccount?: () => Promise<"closed" | "payments_in_progress" | "failed">;
};

/** A labelled on/off switch: state in words as well as position (never colour alone). */
function Toggle({ label, help, on, onChange, t }: { label: string; help?: string; on: boolean; onChange: (on: boolean) => void; t: Strings }) {
  return (
    <div className="flex items-start justify-between gap-4 py-3">
      <div className="min-w-0">
        <p className="font-medium">{label}</p>
        {help && <p className="mt-0.5 text-xs text-muted">{help}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <span className="text-xs text-muted" aria-hidden="true">
          {on ? t.profile.on : t.profile.off}
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label={label}
          onClick={() => onChange(!on)}
          className={`flex h-8 w-14 items-center rounded-full px-1 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
            on ? "justify-end bg-accent" : "justify-start bg-line"
          }`}
        >
          <span className={`size-6 rounded-full shadow-sm ${on ? "bg-[#171C46]" : "bg-white"}`} />
        </button>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-5">
      <h2 className="px-1 text-xs font-semibold tracking-wide text-muted uppercase">{title}</h2>
      <div className="mt-2 divide-y divide-line rounded-2xl glass px-4">{children}</div>
    </section>
  );
}

/** Profile (PRD §7 navigation; AUTH settings): preferences, accounts, voice, privacy, mode, sign out. */
export function ProfileScreen(props: Props) {
  const { t, profile, settings } = props;
  const p = t.profile;
  const accountsState = useSyncExternalStore(props.accounts.subscribe, props.accounts.getState);
  const defaultAccount = accountsState.accounts.find((a) => a.isDefault && a.status === "connected");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [tapSounds, setTapSoundsState] = useState(tapSoundsOn);
  const [talkOver, setTalkOverState] = useState(talkOverOn);
  const [nameDraft, setNameDraft] = useState(() => profile?.name ?? "");
  const [nameSaved, setNameSaved] = useState(false);
  const [closing, setClosing] = useState<"no" | "asking" | "busy" | "payments_in_progress" | "failed">("no");
  const [understood, setUnderstood] = useState(false);
  const closeAccount = async () => {
    if (!props.onCloseAccount || !understood) return;
    setClosing("busy");
    const outcome = await props.onCloseAccount().catch(() => "failed" as const);
    if (outcome !== "closed") setClosing(outcome);
  };
  const phone = profile ? normalizeGhanaPhone(profile.phone) : null;

  const segmented = <T extends string>(value: T, options: Array<[T, string]>, onChange: (v: T) => void, label: string) => (
    <div className="flex items-center justify-between gap-4 py-3">
      <p className="font-medium">{label}</p>
      <div className="flex rounded-full border border-line p-0.5" role="radiogroup" aria-label={label}>
        {options.map(([v, text]) => (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={value === v}
            onClick={() => onChange(v)}
            className={`min-h-9 rounded-full px-3 text-sm font-medium ${value === v ? "bg-brand text-white dark:bg-accent dark:text-brand" : "text-muted"}`}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <div className="flex h-full flex-col bg-canvas">
      <header className="flex items-center gap-2 px-5 pt-5 pb-2">
        <h1 className="flex-1 text-[1.75rem] font-semibold">{p.title}</h1>
        <DemoBadge label={t.demoMode} />
      </header>
      <main className="flex-1 overflow-y-auto px-5 pb-8">
        <div className="flex items-center gap-3 rounded-2xl glass p-4">
          <span className="grid size-12 place-items-center rounded-full bg-brand/10 dark:bg-white/10">
            <UserRound {...ICON} size={22} />
          </span>
          <div className="min-w-0">
            <p className="text-xs text-muted">{profile ? p.signedInAs : p.notSignedIn}</p>
            {profile && cleanName(profile.name ?? "") && <p className="text-lg font-semibold" data-testid="profile-name">{cleanName(profile.name ?? "")}</p>}
            {profile && (
              <p className="font-semibold">
                {phone?.ok ? maskPhone(phone.phone) : "—"} · {p.mode[profile.mode]}
              </p>
            )}
            {!LIVE && <p className="text-xs text-muted">{p.demo}</p>}
          </div>
        </div>

        {profile && props.onName && (
          <form
            className="mt-3 rounded-2xl glass p-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (nameDraft.trim() !== "" && !cleanName(nameDraft)) return;
              props.onName!(cleanName(nameDraft) ?? "");
              setNameSaved(true);
            }}
          >
            <label htmlFor="profile-name-input" className="text-sm font-medium">
              {p.nameLabel}
            </label>
            <div className="mt-2 flex gap-2">
              <input
                id="profile-name-input"
                type="text"
                maxLength={40}
                autoComplete="given-name"
                value={nameDraft}
                onChange={(e) => {
                  setNameDraft(e.target.value);
                  setNameSaved(false);
                }}
                placeholder={p.namePlaceholder}
                className="min-h-11 flex-1 rounded-xl border border-line bg-surface px-3 text-base focus-visible:outline-2 focus-visible:outline-accent"
              />
              <button type="submit" className="min-h-11 rounded-xl bg-brand px-4 text-sm font-medium text-white focus-visible:outline-2 focus-visible:outline-accent">
                {p.nameSave}
              </button>
            </div>
            {nameDraft.trim() !== "" && !cleanName(nameDraft) ? <p className="mt-1 text-sm text-error">{p.nameInvalid}</p> : nameSaved && <p role="status" className="mt-1 text-sm text-success">{p.nameSaved}</p>}
          </form>
        )}

        {props.onNetworks && (
          <button type="button" data-testid="open-networks" onClick={props.onNetworks} className="mt-3 flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl glass px-4 py-3 text-left focus-visible:outline-2 focus-visible:outline-accent">
            <span>
              <span className="block font-medium">{t.networks.open}</span>
              <span className="block text-xs text-muted">{t.networks.openHelp}</span>
            </span>
            <ChevronRight {...ICON} size={18} className="text-muted" />
          </button>
        )}

        {canBeAssistant() && (
          <button type="button" data-testid="make-assistant" onClick={openAssistantSettings} className="mt-3 flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl glass px-4 py-3 text-left focus-visible:outline-2 focus-visible:outline-accent">
            <span>
              <span className="block font-medium">{settings.language === "tw" ? "Kasa kyerɛ me a wommue app no" : "Talk to me without opening the app"}</span>
              <span className="block text-xs text-muted">
                {settings.language === "tw"
                  ? "Wɔ Settings mu, paw Voice Finance sɛ “Digital assistant app”. Afei mia power button no kyɛ na kasa."
                  : "In Settings, choose Voice Finance as the “Digital assistant app”. Then hold the power button and talk."}
              </span>
            </span>
            <ChevronRight {...ICON} size={18} className="text-muted" />
          </button>
        )}

        <Section title={p.sections.preferences}>
          {segmented(settings.language, [["en", "English"], ["tw", "Twi"]], props.onLanguage, p.language)}
          {segmented(settings.theme, [["light", p.light], ["dark", p.dark]], props.onTheme, p.theme)}
          <Toggle label={p.hideBalances} on={settings.hidden} onChange={props.onHidden} t={t} />
        </Section>

        <Section title={p.sections.accessibility}>
          <div className="py-3">
            <p className="font-medium" id="text-size-label">
              {p.textSize}
            </p>
            <p className="mt-0.5 text-xs text-muted">{p.textSizeHelp}</p>
            {/* The options show their own size, so the choice is visible before choosing. */}
            <div className="mt-2 grid grid-cols-3 gap-2" role="radiogroup" aria-labelledby="text-size-label">
              {TEXT_SIZES.map((size, i) => (
                <button
                  key={size}
                  type="button"
                  role="radio"
                  aria-checked={settings.textSize === size}
                  onClick={() => props.onTextSize(size)}
                  className={`flex min-h-14 flex-col items-center justify-center rounded-xl border px-1 font-medium ${
                    settings.textSize === size ? "border-brand bg-brand text-white dark:border-accent dark:bg-accent dark:text-brand" : "border-line"
                  }`}
                >
                  <span aria-hidden="true" className={["text-base", "text-lg", "text-xl"][i]}>
                    Aa
                  </span>
                  <span className="text-xs">{p.textSizes[size]}</span>
                </button>
              ))}
            </div>
          </div>
          <Toggle label={p.simpleMode} help={p.simpleModeHelp} on={settings.simpleMode} onChange={props.onSimpleMode} t={t} />
          <Toggle label={p.lowData} help={p.lowDataHelp} on={settings.lowData} onChange={props.onLowData} t={t} />
        </Section>

        <Section title={p.sections.accounts}>
          <button type="button" onClick={props.onManageAccounts} className="flex min-h-14 w-full items-center justify-between gap-3 py-3 text-left">
            <span>
              <span className="block font-medium">{p.manageAccounts}</span>
              <span className="block text-xs text-muted">
                {p.defaultAccount}: {defaultAccount ? defaultAccount.name : p.noDefault}
              </span>
            </span>
            <ChevronRight {...ICON} size={18} className="text-muted" />
          </button>
        </Section>

        <Section title={p.sections.voice}>
          <Toggle label={p.voiceConsent} help={settings.voiceConsent ? p.voiceConsentOn : p.voiceConsentOff} on={settings.voiceConsent} onChange={props.onVoiceConsent} t={t} />
          <Toggle label={p.spokenReplies} help={p.spokenRepliesHelp} on={settings.spokenReplies} onChange={props.onSpokenReplies} t={t} />
          <Toggle
            label={p.tapSounds}
            help={p.tapSoundsHelp}
            on={tapSounds}
            onChange={(on) => {
              setTapSounds(on);
              setTapSoundsState(on);
            }}
            t={t}
          />
          <Toggle
            label={p.talkOver}
            help={p.talkOverHelp}
            on={talkOver}
            onChange={(on) => {
              setTalkOver(on);
              setTalkOverState(on);
            }}
            t={t}
          />
        </Section>

        <Section title={p.sections.privacy}>
          <button type="button" onClick={props.onRecipients} className="flex min-h-14 w-full items-center justify-between gap-3 py-3 text-left">
            <span>
              <span className="block font-medium">{p.recipients}</span>
              <span className="block text-xs text-muted">{p.recipientsHelp}</span>
            </span>
            <ChevronRight {...ICON} size={18} className="text-muted" />
          </button>
          <button type="button" onClick={props.onSafety} className="flex min-h-14 w-full items-center justify-between gap-3 py-3 text-left">
            <span>
              <span className="block font-medium">{t.safety.open}</span>
              <span className="block text-xs text-muted">{t.safety.openHint}</span>
            </span>
            <ChevronRight {...ICON} size={18} className="text-muted" />
          </button>
          {/* Real mode: a website can't read the phone's contacts, so names come from saved recipients only. */}
          {!LIVE && <Toggle label={p.contacts} help={p.contactsHelp} on={profile?.contactsAllowed ?? true} onChange={props.onContacts} t={t} />}
          <p className="flex items-start gap-2 py-3 text-sm">
            <ShieldCheck {...ICON} size={18} className="mt-0.5 shrink-0 text-success" />
            {p.pinNote}
          </p>
          <p className="py-3 text-sm" data-testid="pilot-free">{p.pilotFree}</p>
          <p className="py-3 text-xs text-muted">{p.privacySummary}</p>
        </Section>

        <Section title={p.devices}>
          {props.devices ? (
            props.devices.map((d) => (
              <div key={d.id} className="flex items-center justify-between gap-3 py-3">
                <div>
                  <p className="font-medium">{d.current ? `${d.device} (${p.thisDevice})` : d.device}</p>
                  <p className="text-xs text-muted">{p.lastSeen(new Date(d.lastSeenAt).toLocaleString("en-GH", { timeZone: "Africa/Accra" }))}</p>
                </div>
                {!d.current && props.onSignOutDevice && (
                  <button type="button" onClick={() => props.onSignOutDevice?.(d.id)} className="min-h-10 rounded-xl border border-line px-3 text-sm font-medium">
                    {p.signOutDevice}
                  </button>
                )}
              </div>
            ))
          ) : (
            <p className="py-3 text-xs text-muted">{p.devicesLocal}</p>
          )}
        </Section>

        {(props.onAgentMode || props.onBusinessMode) && (
        <Section title={p.sections.modeTitle}>
          {props.onAgentMode && (
            <button type="button" onClick={props.onAgentMode} className="flex min-h-14 w-full items-center justify-between border-b border-line py-3 text-left font-medium">
              {p.switchToAgent}
              <ChevronRight {...ICON} size={18} className="text-muted" />
            </button>
          )}
          {props.onBusinessMode && (
            <button type="button" onClick={props.onBusinessMode} className="flex min-h-14 w-full items-center justify-between py-3 text-left font-medium">
              {p.switchToBusiness}
              <ChevronRight {...ICON} size={18} className="text-muted" />
            </button>
          )}
        </Section>
        )}

        {/* Who made the app (helps tell it from copies), and a thank-you to a teammate's own work. */}
        <section aria-labelledby="about-title" className="glass mt-6 rounded-2xl p-4" data-testid="about">
          <h2 id="about-title" className="eyebrow">{p.about.title}</h2>
          <img
            src="/brand/integraflow.webp"
            alt="IntegraFlow Systems Group logo"
            width={480}
            height={466}
            className="mt-3 h-auto w-40 rounded-xl bg-white p-2"
          />
          <p className="mt-2 font-display text-[1.375rem] leading-snug">{p.about.madeBy}</p>
          <p className="mt-1 text-sm text-muted">{p.about.official}</p>
          <a
            href="https://www.snapchat.com/add/integraflow"
            target="_blank"
            rel="noopener noreferrer"
            className="mt-3 inline-flex min-h-11 items-center rounded-full border border-line px-4 text-sm font-medium hover:border-accent focus-visible:outline-2 focus-visible:outline-accent"
          >
            {p.about.contact}
          </a>
          <div className="mt-4 border-t border-line pt-3">
            <p className="text-sm font-semibold">{p.about.friendTitle}</p>
            <img
              src="/brand/herspace.webp"
              alt="HerSpace logo"
              width={480}
              height={157}
              className="mt-2 h-auto w-48 rounded-xl bg-white p-2"
            />
            <p className="mt-2 text-sm text-muted">{p.about.friend}</p>
            <a
              href="https://herspace.refreshingmarmalade1.chatgpt.site"
              target="_blank"
              rel="noopener noreferrer"
              className="mt-3 inline-flex min-h-11 items-center rounded-full border border-line px-4 text-sm font-medium hover:border-accent focus-visible:outline-2 focus-visible:outline-accent"
            >
              {p.about.friendVisit}
            </a>
          </div>
        </section>

        <div className="mt-6 flex flex-col gap-3">
          <button
            type="button"
            onClick={props.onSignOut}
            className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-line bg-surface font-medium focus-visible:outline-2 focus-visible:outline-accent"
          >
            <LogOut {...ICON} size={18} />
            {p.signOut}
          </button>
          <p className="-mt-1 text-center text-xs text-muted">{p.signOutHelp}</p>
          {confirmDelete ? (
            <div role="alertdialog" aria-label={p.deleteData} className="rounded-xl border border-error/30 bg-error/5 p-3">
              <p className="text-sm">{p.deleteConfirm}</p>
              <div className="mt-2 flex gap-2">
                <button type="button" onClick={props.onDeleteData} className="min-h-11 rounded-xl bg-error px-4 font-medium text-white">
                  {p.deleteYes}
                </button>
                <button type="button" onClick={() => setConfirmDelete(false)} className="min-h-11 rounded-xl border border-line bg-surface px-4 font-medium">
                  {p.cancel}
                </button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirmDelete(true)} className="flex min-h-12 items-center justify-center gap-2 rounded-xl font-medium text-error">
              <Trash2 {...ICON} size={18} />
              {p.deleteData}
            </button>
          )}
          {props.onCloseAccount &&
            (closing === "no" ? (
              <div className="mt-2 border-t border-line pt-4">
                <button
                  type="button"
                  onClick={() => setClosing("asking")}
                  className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl font-medium text-error"
                >
                  <CircleX {...ICON} size={18} />
                  {p.closeAccount}
                </button>
                <p className="mt-1 text-center text-xs text-muted">{p.closeAccountHelp}</p>
              </div>
            ) : (
              <div role="alertdialog" aria-labelledby="close-title" className="mt-2 rounded-xl border border-error/30 bg-error/5 p-3">
                <p id="close-title" className="font-semibold">
                  {p.closeTitle}
                </p>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
                  {p.closePoints.map((point) => (
                    <li key={point}>{point}</li>
                  ))}
                </ul>
                <label className="mt-3 flex min-h-11 items-center gap-3 text-sm font-medium">
                  <input type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} className="size-5 accent-error" />
                  {p.closeUnderstand}
                </label>
                {(closing === "payments_in_progress" || closing === "failed") && (
                  <p role="alert" className="mt-2 text-sm text-error">
                    {closing === "payments_in_progress" ? p.closeInProgress : p.closeFailed}
                  </p>
                )}
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={!understood || closing === "busy"}
                    onClick={() => void closeAccount()}
                    className="min-h-11 rounded-xl bg-error px-4 font-medium text-white disabled:opacity-50"
                  >
                    {closing === "busy" ? p.closeBusy : p.closeYes}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setClosing("no");
                      setUnderstood(false);
                    }}
                    className="min-h-11 rounded-xl border border-line bg-surface px-4 font-medium"
                  >
                    {p.cancel}
                  </button>
                </div>
              </div>
            ))}
        </div>
      </main>
    </div>
  );
}
