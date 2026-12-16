/**
 * Demo data for the simulated providers. Every name and number here is
 * fictional and exists only so the prototype has something to show.
 */

import { cedis, pesewas } from "../money.js";
import type { MockAccount, MockBankAccount, MockProviderConfig, MockRegisteredNumber } from "./mock.js";

/** A shared "registered names" directory, standing in for provider name lookups. */
export const DEMO_DIRECTORY: readonly MockRegisteredNumber[] = [
  { phoneE164: "+233558800487", registeredName: "Ama Mensah", network: "MTN" },
  { phoneE164: "+233201234567", registeredName: "Ama Boateng", network: "Telecel" },
  { phoneE164: "+233241112233", registeredName: "Kofi Asante", network: "MTN" },
  { phoneE164: "+233265554433", registeredName: "Akosua Owusu", network: "AT" },
  { phoneE164: "+233249998877", registeredName: "Kwabena Ofori", network: "MTN" },
];

/** Bank accounts to pay (fictional numbers and names at real Ghanaian banks). */
export const DEMO_BANK_DIRECTORY: readonly MockBankAccount[] = [
  { bankCode: "gcb", accountNumber: "1021300040506", accountName: "Kwame Boateng" },
  { bankCode: "eco", accountNumber: "1441000123456", accountName: "Efua Sarpong" },
  { bankCode: "cal", accountNumber: "1400002345678", accountName: "Abena Kyei" },
  { bankCode: "stb", accountNumber: "9040001234567", accountName: "Kojo Mensah Enterprises" },
];

const account = (id: string, displayName: string, balanceCedis: number, number: string): MockAccount => ({
  id,
  displayName,
  balance: cedis(balanceCedis),
  number,
});

/** Default fee: 1% with a GH₵0.50 minimum and GH₵10 maximum (made up for the demo). */
const DEMO_FEE = { basisPoints: 100, min: pesewas(50), max: cedis(10) } as const;
/** Made-up per-payment limits for the demo (not any provider's real limits). */
const DEMO_WALLET_LIMIT = cedis(5_000);
const DEMO_BANK_LIMIT = cedis(20_000);

export const DEMO_PROVIDERS: readonly MockProviderConfig[] = [
  {
    providerId: "mtn-momo",
    providerName: "MTN MoMo",
    kind: "mobile_money",
    accounts: [account("mtn-momo-main", "MTN MoMo", 1_250, "024 400 1250")],
    directory: DEMO_DIRECTORY,
    bankDirectory: DEMO_BANK_DIRECTORY,
    fee: DEMO_FEE,
    maxPerPayment: DEMO_WALLET_LIMIT,
    // Demo only: lets the balance-sweep rule run. Real mandate support is unconfirmed (PRD §17).
    capabilities: ["link_account", "verify_recipient", "balance", "quote", "authorise", "submit", "status", "mandates"],
  },
  {
    providerId: "telecel-cash",
    providerName: "Telecel Cash",
    kind: "mobile_money",
    accounts: [account("telecel-cash-main", "Telecel Cash", 600, "020 600 0600")],
    directory: DEMO_DIRECTORY,
    bankDirectory: DEMO_BANK_DIRECTORY,
    fee: DEMO_FEE,
    maxPerPayment: DEMO_WALLET_LIMIT,
  },
  {
    providerId: "at-money",
    providerName: "AT Money",
    kind: "mobile_money",
    accounts: [account("at-money-main", "AT Money", 0, "026 700 0007")],
    directory: DEMO_DIRECTORY,
    bankDirectory: DEMO_BANK_DIRECTORY,
    fee: DEMO_FEE,
    maxPerPayment: DEMO_WALLET_LIMIT,
  },
  {
    providerId: "gcb-bank",
    providerName: "GCB Bank",
    kind: "bank",
    accounts: [account("gcb-savings", "GCB Savings", 3_000, "1021 3000 4050")],
    directory: DEMO_DIRECTORY,
    bankDirectory: DEMO_BANK_DIRECTORY,
    fee: { basisPoints: 50, min: cedis(1), max: cedis(15) },
    maxPerPayment: DEMO_BANK_LIMIT,
    // Mandates (automatic debits): demo bank and demo MTN wallet only.
    capabilities: ["link_account", "verify_recipient", "balance", "quote", "authorise", "submit", "status", "mandates"],
  },
];

/**
 * A provider the demo user has not linked yet, so "Add an account" has
 * something to find. Use account number 1441 0001 2345 (fictional).
 */
export const DEMO_UNLINKED_PROVIDERS: readonly MockProviderConfig[] = [
  {
    providerId: "eco-bank",
    providerName: "Ecobank",
    kind: "bank",
    accounts: [account("ecobank-current", "Ecobank Current", 800, "1441 0001 2345")],
    directory: DEMO_DIRECTORY,
    bankDirectory: DEMO_BANK_DIRECTORY,
    fee: { basisPoints: 50, min: cedis(1), max: cedis(15) },
    maxPerPayment: DEMO_BANK_LIMIT,
  },
];

/** Every simulated provider: the linked ones and the one left to add. */
export const ALL_DEMO_PROVIDERS: readonly MockProviderConfig[] = [...DEMO_PROVIDERS, ...DEMO_UNLINKED_PROVIDERS];
