/**
 * Banks, before a payment partner: the person's own bank's USSD menu (src/rails/catalog/
 * ghana_banks_catalog.json, checked 19 Dec 2026). Only codes the catalog allows to be dialled:
 * none marked not found, conflicting or suspended. Banks don't publish their menu steps, so the
 * card shows what to type (bank, account number, amount) and the person follows the bank's menu
 * and types their PIN on the bank's own screen. Never an app login, never a PIN here.
 */
import { BANKS_CATALOG, dialableCode } from "../../../src/rails/catalog.js";

export type UssdBank = {
  id: string;
  name: string;
  code: string;
  /** "official": on the bank's own site; "press": news reports; "third_party": public lists only. */
  source: "official" | "press" | "third_party";
};

export const USSD_BANKS: readonly UssdBank[] = BANKS_CATALOG.banks.flatMap((b) => {
  const code = dialableCode(b);
  if (!code) return [];
  const status = b.verification.status;
  const source = status === "official" || status === "press" ? status : "third_party";
  return [{ id: b.bankCode, name: b.name, code, source }];
});

/** Other names people say for a bank. */
const ALIASES: Record<string, readonly string[]> = {
  gcb: ["gcb", "ghana commercial", "ghana commercial bank"],
  eco: ["ecobank", "eco bank", "eco"],
  fid: ["fidelity"],
  absa: ["absa", "barclays"],
  cal: ["calbank", "cal bank", "cal"],
  stb: ["stanbic"],
  access: ["access", "access bank"],
  cbg: ["cbg", "consolidated", "consolidated bank"],
  adb: ["adb", "agricultural development", "agric bank"],
  boa: ["boa", "bank of africa"],
  fbn: ["firstbank", "first bank", "fbn"],
  fab: ["first atlantic", "fab"],
  gtb: ["gtbank", "gt bank", "gtb", "guaranty trust"],
  pbl: ["prudential"],
  rep: ["republic", "republic bank"],
  uba: ["uba", "united bank for africa"],
  zen: ["zenith"],
  nib: ["nib", "national investment", "national investment bank"],
  obsic: ["omnibsic", "omni bsic", "omni"],
  ghanapay: ["ghanapay", "ghana pay"],
};

/** The bank named in some words ("my GCB", "Ecobank account", "from Stanbic"), or null. Longest name wins. */
export function bankIn(words: string): UssdBank | null {
  const w = ` ${words.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ")} `;
  let best: { bank: UssdBank; length: number } | null = null;
  for (const bank of USSD_BANKS) {
    for (const alias of [...(ALIASES[bank.id] ?? []), bank.name.toLowerCase()]) {
      if (w.includes(` ${alias} `) && (!best || alias.length > best.length)) best = { bank, length: alias.length };
    }
  }
  return best?.bank ?? null;
}

export const bankById = (id: string) => USSD_BANKS.find((b) => b.id === id) ?? null;

/** The banks offered as buttons when asking (the most used first); any other can be typed. */
export const COMMON_BANKS: readonly string[] = ["gcb", "eco", "absa", "stb", "fid", "cal"];

let bankThisVisit: string | null = null;

/** The bank the person sends from, remembered on this phone only. */
export const savedBank = {
  get(): string | null {
    try {
      const v = localStorage.getItem("myBank");
      return v && bankById(v) ? v : bankThisVisit;
    } catch {
      return bankThisVisit;
    }
  },
  set(id: string): void {
    bankThisVisit = id;
    try {
      localStorage.setItem("myBank", id);
    } catch {
      // Private mode: asked again next time.
    }
  },
};
