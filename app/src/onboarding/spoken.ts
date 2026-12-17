/**
 * Phase 5 low-literacy onboarding (PRD §22.1, Conv. PRD ACCESS): what each sign-up step
 * says aloud when "Read this to me" is on or Listen is pressed. Short sentences, one
 * action each, the same words as the button to press.
 *
 * Never spoken: the sign-in code (it could be overheard; it's typed from the text
 * message). A phone number is read back digit by digit so it can be checked by ear.
 * The Twi scripts are drafts for a native speaker to review, and are only spoken where
 * the phone has a Twi (Akan) voice.
 */

import type { Language } from "../i18n";
import type { Mode, Step } from "./flow";

const DIGITS: Record<Language, readonly string[]> = {
  en: ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"],
  tw: ["hwee", "baako", "mmienu", "mmiɛnsa", "ɛnan", "enum", "nsia", "nson", "nwɔtwe", "nkron"],
};

/** "055 880 0487" → "zero, five, five. eight, eight, zero. zero, four, eight, seven." */
export function sayDigits(text: string, language: Language): string {
  return text
    .trim()
    .split(/\s+/)
    .map((group) =>
      [...group]
        .filter((c) => /\d/.test(c))
        .map((d) => DIGITS[language][Number(d)])
        .join(", "),
    )
    .filter((g) => g !== "")
    .join(". ");
}

export type ScriptContext = {
  /** The number typed so far, formatted for reading (phone step). */
  typedPhone?: string | null;
  /** The number the code was sent to (code step). */
  sentTo?: string | null;
  mode?: Mode;
};

type Script = (c: ScriptContext) => string;

const EN: Record<Step, Script> = {
  welcome: () =>
    "Welcome. This app helps you send money, pay bills and check your balance by talking. It never asks for your PIN or password. To start, press the big button at the bottom: Get started.",
  language: () => "Choose your language. Press English, or press Twi. Then press Continue at the bottom.",
  phone: (c) =>
    (c.typedPhone ? `You typed: ${sayDigits(c.typedPhone, "en")}. If that is right, press Send code at the bottom. ` : "Type your phone number in the box. It has ten numbers and starts with zero. ") +
    (c.typedPhone ? "" : "Then press Send code at the bottom."),
  code: (c) =>
    `We sent a code by text message${c.sentTo ? ` to ${sayDigits(c.sentTo, "en")}` : ""}. Type the six numbers from the message in the box. Then press Verify. Never tell this code to anyone who calls you.`,
  mode: () => "Who is this app for? Press: Personal, for your own money. Or Mobile Money agent, if you run a mobile money shop. Or Business. Then press Continue.",
  privacy: () =>
    "Your privacy. We only use your information to run this app. We never ask for your PIN or password. We never sell your information. If you agree, press the box, then press Continue.",
  permissions: () =>
    "Two questions. One: may the app use your microphone, so you can talk to it? Two: may it see your contacts, so you can pay people by name? Press Allow, or Not now. You can change this later. Then press Finish.",
  done: () =>
    "You're ready. Choose how the app looks: Simple, with only big buttons. Or Full, with everything. You can change this later in Profile. Then press Open the app.",
};

const TW: Record<Step, Script> = {
  welcome: () =>
    "Akwaaba. App yi boa wo ma wode wo nne soma sika, tua bills, na hwɛ wo sika. Ɛremmisa wo PIN anaa password da. Sɛ wopɛ sɛ wofiti aseɛ a, mia button kɛseɛ a ɛwɔ aseɛ no: Fi aseɛ.",
  language: () => "Paw wo kasa. Mia English, anaa mia Twi. Afei mia Toa so wɔ aseɛ.",
  phone: (c) =>
    c.typedPhone
      ? `Wokyerɛwee: ${sayDigits(c.typedPhone, "tw")}. Sɛ ɛyɛ nokware a, mia Soma code wɔ aseɛ.`
      : "Kyerɛw wo fon nɔma wɔ adaka no mu. Ɛwɔ nɔma du, na efiti hwee so. Afei mia Soma code wɔ aseɛ.",
  code: (c) =>
    `Yɛde code ama wo wɔ text message mu${c.sentTo ? ` wɔ ${sayDigits(c.sentTo, "tw")} so` : ""}. Kyerɛw nɔma nsia a ɛwɔ nkra no mu wɔ adaka no mu. Afei mia Hwɛ mu. Nka code yi nkyerɛ obiara a ɔfrɛ wo.`,
  mode: () => "Hwan na app yi wɔ ma no? Mia: Wo ankasa, ma wo ankasa sika. Anaa Mobile Money agent, sɛ wowɔ mobile money dwumadibea. Anaa Adwuma. Afei mia Toa so.",
  privacy: () =>
    "Wo kokoam nsɛm. Yɛde wo nsɛm yɛ app yi adwuma nko ara. Yɛremmisa wo PIN anaa password da. Yɛntɔn wo nsɛm da. Sɛ wopene so a, mia adaka no, afei mia Toa so.",
  permissions: () =>
    "Nsɛmmisa mmienu. Baako: app no betumi de wo microphone adi dwuma, na woatumi akasa akyerɛ no? Mmienu: ɛbetumi ahwɛ wo contacts, na woatumi de din atua nnipa ka? Mia Ma kwan, anaa Ɛnnɛ deɛ, daabi. Wobɛtumi asesa akyiri yi. Afei mia Wie.",
  done: () =>
    "Woawie. Paw sɛnea app no bɛyɛ: Mmerɛ, button akɛseɛ nko ara. Anaa Ne nyinaa. Wobɛtumi asesa wɔ Wo ho mu. Afei mia Bue app no.",
};

/** What the step says aloud, in the chosen language. Never contains the sign-in code. */
export function stepScript(step: Step, language: Language, context: ScriptContext = {}): string {
  return (language === "tw" ? TW : EN)[step](context);
}
