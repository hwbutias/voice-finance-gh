/**
 * DEMO business records: a provisions shop's last two weeks, so Business mode
 * isn't empty. Used by the dev server's demo user and by the in-browser demo.
 * Built through the same checks as real records. Clearly labelled as demo.
 */

import { dayOf, recordEntry, voidEntry, type BusinessEntry, type EntryCategory, type EntryKind, type PaymentMethod } from "./business.js";
import { pesewas } from "./money.js";

export const DEMO_BUSINESS = { name: "Akua's Provisions (demo)", trade: "Provisions shop" } as const;

// [days ago, kind, cedis, category, method, note]
const ROWS: Array<[number, EntryKind, number, EntryCategory, PaymentMethod, string | null]> = [
  [13, "expense", 900, "stock", "momo", "Rice and oil from Makola"],
  [13, "sale", 420, "goods", "cash", null],
  [12, "sale", 380.5, "goods", "cash", null],
  [12, "expense", 30, "transport", "cash", "Trotro to Makola"],
  [11, "sale", 510, "goods", "momo", null],
  [10, "expense", 600, "rent", "bank", "Shop rent, December"],
  [9, "sale", 290, "goods", "cash", null],
  [8, "sale", 335, "goods", "cash", null],
  [8, "expense", 45, "utilities", "momo", "ECG prepaid"],
  [6, "sale", 460, "goods", "momo", null],
  [5, "sale", 300, "goods", "cash", null],
  [5, "expense", 250, "wages", "cash", "Kofi, helper"],
  [4, "sale", 275, "goods", "cash", null],
  [2, "expense", 750, "stock", "momo", "Sugar and milk"],
  [2, "sale", 410, "goods", "cash", null],
  [1, "sale", 365, "goods", "momo", null],
  [1, "expense", 20, "airtime_data", "momo", null],
  [0, "sale", 180, "goods", "cash", "Morning sales"],
  [0, "expense", 15, "transport", "cash", null],
];

/** Demo records ending today. One was entered wrong and cancelled, to show how corrections look. */
export function demoBusinessEntries(now: Date, idPrefix = "DEMO-BIZ"): BusinessEntry[] {
  const entries: BusinessEntry[] = [];
  let n = 0;
  const add = (daysAgo: number, kind: EntryKind, amount: number, category: EntryCategory, method: PaymentMethod, note: string | null) => {
    const when = new Date(now.getTime() - daysAgo * 86_400_000);
    const r = recordEntry(entries, { id: `${idPrefix}-${String(++n).padStart(3, "0")}`, kind, amount: pesewas(Math.round(amount * 100)), category, method, note, occurredOn: dayOf(when), now: when });
    if (r.ok) entries.push(r.value);
    return r.ok ? r.value : null;
  };
  for (const row of ROWS) add(...row);
  const wrong = add(3, "sale", 4_000, "goods", "cash", null);
  if (wrong) {
    const v = voidEntry(wrong, "Typed 4000, it was 400", new Date(now.getTime() - 3 * 86_400_000 + 60_000));
    if (v.ok) entries[entries.length - 1] = v.value;
    add(3, "sale", 400, "goods", "cash", null);
  }
  return entries;
}
