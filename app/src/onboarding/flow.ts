/**
 * Onboarding (PRD AUTH-001, AUTH-01..09), without UI.
 *
 *   welcome → language → phone → code → mode → privacy → permissions → done
 *
 * PROTOTYPE: the sign-in code is generated here and shown on screen; no SMS is
 * sent. Real phone verification needs an identity/SMS provider (not chosen).
 * This code is only for signing in to this app. It is never a Mobile Money
 * PIN or a bank OTP, and the app never asks for those (PRD §14).
 *
 * Choices are kept on this device. Server-side accounts and sessions are the
 * later "working app sign-in" step.
 */

import { normalizeGhanaPhone, type GhanaPhone } from "../../../src/phone.js";
import type { Language } from "../i18n";

export const STEPS = ["welcome", "language", "phone", "code", "mode", "privacy", "permissions", "done"] as const;
export type Step = (typeof STEPS)[number];

export type Mode = "individual" | "business" | "agent";
export const AVAILABLE_MODES: readonly Mode[] = ["individual", "agent", "business"];

export type Profile = {
  phone: string;
  language: Language;
  mode: Mode;
  agreedAt: string;
  /** Optional (AUTH-09): without it, the assistant can't match names, only numbers. */
  contactsAllowed: boolean;
  /** AUTH-08: recorded as voice consent when given. */
  microphoneAllowed: boolean;
  /** What the assistant calls the person ("Ama"). Optional; kept on this phone only. */
  name?: string;
};

/** A first name or nickname as typed: letters, spaces, apostrophes and hyphens, at most 40. Null if none. */
export function cleanName(typed: string): string | null {
  const name = typed.trim().replace(/\s+/g, " ");
  if (name === "" || name.length > 40 || !/^[\p{L}][\p{L}\p{M} '.-]*$/u.test(name)) return null;
  return name;
}

export type CodeCheck = "ok" | "wrong" | "expired" | "too_many_attempts";

export const CODE_TTL_MS = 5 * 60_000;
export const MAX_ATTEMPTS = 5;

export type PendingCode = { code: string; phone: string; sentAt: number; attempts: number };

/** A fresh 6-digit demo code for a phone number. */
export function issueCode(phone: GhanaPhone, now: number, random: () => number = Math.random): PendingCode {
  const code = String(Math.floor(random() * 1_000_000)).padStart(6, "0");
  return { code, phone: phone.e164, sentAt: now, attempts: 0 };
}

/** Check what the user typed. Returns the updated pending code (attempts counted). */
export function checkCode(pending: PendingCode, typed: string, now: number): { result: CodeCheck; pending: PendingCode } {
  if (pending.attempts >= MAX_ATTEMPTS) return { result: "too_many_attempts", pending };
  if (now - pending.sentAt > CODE_TTL_MS) return { result: "expired", pending };
  const next = { ...pending, attempts: pending.attempts + 1 };
  return { result: typed.replace(/\s/g, "") === pending.code ? "ok" : "wrong", pending: next };
}

export function parsePhone(input: string): GhanaPhone | null {
  const result = normalizeGhanaPhone(input);
  return result.ok ? result.phone : null;
}

export function nextStep(step: Step): Step {
  return STEPS[Math.min(STEPS.indexOf(step) + 1, STEPS.length - 1)]!;
}

export function previousStep(step: Step): Step {
  // Once the code is verified, "back" goes to the phone number, not to a used code.
  if (step === "mode") return "phone";
  return STEPS[Math.max(STEPS.indexOf(step) - 1, 0)]!;
}

// ---- stored on this device ---------------------------------------------------

const KEY = "onboarding";

export function loadProfile(): Profile | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Profile) : null;
  } catch {
    return null;
  }
}

export function saveProfile(profile: Profile): void {
  localStorage.setItem(KEY, JSON.stringify(profile));
}

export function clearProfile(): void {
  localStorage.removeItem(KEY);
}

/** Change one setting (Profile tab). Does nothing if nobody has signed up on this device. */
export function updateProfile(change: Partial<Omit<Profile, "phone" | "agreedAt">>): Profile | null {
  const current = loadProfile();
  if (!current) return null;
  const next = { ...current, ...change };
  saveProfile(next);
  return next;
}

/**
 * "Delete my data on this device": everything this app keeps in the browser
 * (profile, consents, account names and choices). Theme and language stay, as
 * they are not personal data. Server-side deletion comes with real sign-in.
 */
export const PERSONAL_KEYS = ["onboarding", "voiceConsent", "voiceReplies", "accountsLocal", "billsSaved", "recipients", "session"] as const;

export function deleteLocalData(storage: Pick<Storage, "removeItem"> = localStorage): void {
  for (const key of PERSONAL_KEYS) storage.removeItem(key);
}
