/**
 * Banks a payment can go to (PRD REC-07), and checks on bank account numbers.
 *
 * Real bank lists and account-name lookups come from the payment partner (not
 * chosen). These are real Ghanaian banks, but every account number and name
 * in the demo directory (provider/demo-data.ts) is made up.
 */

export type Bank = { code: string; name: string };

export const DEMO_BANKS: readonly Bank[] = [
  { code: "gcb", name: "GCB Bank" },
  { code: "eco", name: "Ecobank Ghana" },
  { code: "cal", name: "CalBank" },
  { code: "fid", name: "Fidelity Bank" },
  { code: "stb", name: "Stanbic Bank" },
];

export const findBank = (code: string) => DEMO_BANKS.find((b) => b.code === code) ?? null;

/** "GCB", "ecobank", "Stanbic Bank": the bank a person named, or null. */
export function bankNamed(words: string): Bank | null {
  const w = words.trim().toLowerCase().replace(/\s+bank$/, "");
  if (w === "") return null;
  return DEMO_BANKS.find((b) => b.code === w || b.name.toLowerCase() === words.trim().toLowerCase() || b.name.toLowerCase().split(/\s+/)[0] === w) ?? null;
}

/** Digits only, 10 to 16 of them (Ghanaian bank account numbers vary by bank). */
export function checkAccountNumber(typed: string): { ok: true; accountNumber: string } | { ok: false } {
  const digits = typed.replace(/[\s-]/g, "");
  return /^\d{10,16}$/.test(digits) ? { ok: true, accountNumber: digits } : { ok: false };
}

export type BankRecipient = { bankCode: string; accountNumber: string };

export const bankRecipientId = (r: BankRecipient) => `bank:${r.bankCode}:${r.accountNumber}`;

export function parseBankRecipient(recipientId: string): BankRecipient | null {
  const match = /^bank:([a-z]+):(\d{10,16})$/.exec(recipientId);
  return match ? { bankCode: match[1]!, accountNumber: match[2]! } : null;
}

/** "••• 4506": never the full account number. */
export const maskAccount = (accountNumber: string) => `••• ${accountNumber.slice(-4)}`;
