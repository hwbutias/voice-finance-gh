/**
 * What each network's USSD menu does, for the Networks screen. The codes come from ussd.ts (the
 * same ones the chat uses); the steps only where the network publishes them (ussd.ts sources).
 * "ask" is what the screen types into the chat, so every action goes through the assistant's
 * usual checks and confirmation.
 */
import { ussdAvailable, ussdCode, type MomoNetwork, type UssdPurpose } from "./ussd";

/** official: on the network's own site; owner: given by the app's owner (a customer); menu: code confirmed, steps not published. */
export type ServiceSource = "official" | "owner" | "menu";

export type NetworkService = {
  id: "send" | "balance" | "airtime" | "data" | "bills" | "loan" | "cash";
  purpose: UssdPurpose;
  code: string | null;
  steps: { en: string[]; tw: string[] };
  source: ServiceSource;
  ask: { en: string; tw: string };
};

const ASK: Record<NetworkService["id"], { en: string; tw: string }> = {
  send: { en: "Send money", tw: "Soma sika" },
  balance: { en: "What's my MoMo balance?", tw: "Me MoMo sika yɛ sɛn?" },
  airtime: { en: "Check my airtime", tw: "Hwɛ me credit" },
  data: { en: "Buy data", tw: "Tɔ data" },
  bills: { en: "Pay a bill", tw: "Tua ka" },
  loan: { en: "I need a loan", tw: "Mepɛ loan" },
  cash: { en: "Withdraw cash", tw: "Yi sika" },
};

const PURPOSE: Record<NetworkService["id"], UssdPurpose> = { send: "send", balance: "balance", airtime: "airtime_balance", data: "data", bills: "bill", loan: "loan", cash: "cash_out" };

/** Published steps, per network and service. Missing: the person follows the network's menu. */
const STEPS: Partial<Record<MomoNetwork, Partial<Record<NetworkService["id"], { en: string[]; tw: string[] }>>>> = {
  mtn: {
    send: { en: ["Transfer Money", "MoMo User (or Other Networks)", "The number, then again to confirm", "The amount, then a reference", "Your PIN on MTN's screen"], tw: ["Transfer Money", "MoMo User (anaa Other Networks)", "Nɔma no, na san kyerɛw bio", "Sika dodoɔ, na afei nkyerɛkyerɛmu", "Wo PIN wɔ MTN screen so"] },
    balance: { en: ["My Wallet", "Check Balance", "Your PIN"], tw: ["My Wallet", "Check Balance", "Wo PIN"] },
    bills: { en: ["MoMo Pay & Pay Bill", "Pay Bill", "Choose the biller (ECG…), then follow MTN's prompts"], tw: ["MoMo Pay & Pay Bill", "Pay Bill", "Paw ka no (ECG…), na di MTN nkyerɛkyerɛ akyi"] },
    loan: { en: ["Financial Services", "Loans", "QwikLoan, XpressLoan or Ahomka", "Get a loan, then your PIN"], tw: ["Financial Services", "Loans", "QwikLoan, XpressLoan anaa Ahomka", "Get a loan, na wo PIN"] },
    cash: { en: ["Go to an authorised MTN MoMo agent", "Approve only your amount, on your own phone", "Wait for MTN's own message"], tw: ["Kɔ MTN MoMo agent a wɔama no tumi", "Pene sika dodoɔ a wobisaeɛ nko ara so, wɔ wo fon so", "Twɛn MTN ankasa nkra"] },
  },
  telecel: {
    send: { en: ["Send Money", "Telecel Cash User", "The number, amount and reference", "Your PIN on Telecel's screen"], tw: ["Send Money", "Telecel Cash User", "Nɔma, sika dodoɔ ne nkyerɛkyerɛmu", "Wo PIN wɔ Telecel screen so"] },
    bills: { en: ["Make Payments", "Pay Bill", "Choose the biller if it's listed"], tw: ["Make Payments", "Pay Bill", "Paw ka no sɛ ɛwɔ hɔ a"] },
    cash: { en: ["Withdraw Cash", "From ATM: a voucher for 10 minutes (Ecobank, Absa ATMs)", "Or an authorised agent: approve only your amount"], tw: ["Withdraw Cash", "From ATM: voucher simma 10 (Ecobank, Absa ATM)", "Anaa agent: pene wo sika dodoɔ nko ara so"] },
  },
  at: {
    cash: { en: ["Go to an authorised AT Money agent", "Approve only your amount, on your own phone", "Wait for AT's own message"], tw: ["Kɔ AT Money agent a wɔama no tumi", "Pene sika dodoɔ a wobisaeɛ nko ara so", "Twɛn AT ankasa nkra"] },
  },
};

/** Codes given by the owner rather than found on the network's site. */
const OWNER: ReadonlyArray<[MomoNetwork, NetworkService["id"]]> = [
  ["mtn", "airtime"],
  ["telecel", "airtime"],
];

export const SERVICE_IDS: readonly NetworkService["id"][] = ["send", "balance", "airtime", "data", "bills", "loan", "cash"];

export function servicesFor(network: MomoNetwork): NetworkService[] {
  return SERVICE_IDS.map((id) => {
    const purpose = PURPOSE[id];
    const code = ussdAvailable(purpose, network) ? ussdCode(purpose, network) : null;
    const steps = STEPS[network]?.[id] ?? { en: [], tw: [] };
    const source: ServiceSource = OWNER.some(([n, s]) => n === network && s === id) ? "owner" : steps.en.length > 0 || id === "data" || (network === "at" && id === "airtime") ? "official" : "menu";
    return { id, purpose, code, steps, source, ask: ASK[id] };
  });
}
