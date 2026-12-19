/**
 * BankExecutionRouter: four rails for bank and bank↔MoMo requests.
 *
 * - OPEN_BANKING_FUTURE_ADAPTER: only with an active, unexpired consent of the right scope, and
 *   only once an adapter is certified and switched on.
 * - LICENSED_API_GIP_RAIL: MOMO_TO_BANK only: the partner collects from the person's wallet
 *   (they approve with their own PIN) and pays the bank account from our pre-funded balance over
 *   GIP, after an account-name check. No API can debit someone's own bank account without Open
 *   Banking consent, so BANK_TO_* never goes here.
 * - BANK_APP_ASSIST_RAIL: the person uses their bank's own app; the app copies the details for
 *   them. It never logs in to, reads or taps inside a bank app.
 * - BANK_USSD_RAIL: the bank's USSD code (opened on Android, a tel: link on iOS and web). Works
 *   offline. Bank menus aren't confirmed, so the person goes through them.
 */
import { dialableCode, findBankEntry, telUrl } from "./catalog.js";
import type { BankDirection, BankRouteDecision, BankRouteInput, OpenBankingConsent, OpenBankingScope } from "./types.js";

const SCOPE_FOR: Record<BankDirection, OpenBankingScope | null> = {
  BALANCE: "balances:read",
  BANK_TO_MOMO: "payments:initiate",
  BANK_TO_BANK_GIP: "payments:initiate",
  MOMO_TO_BANK: null, // the bank receives: nothing to consent to at the bank
  APPROVE_BANK_TO_WALLET: null, // approvals stay on the bank's own channel
};

export function activeConsent(consents: OpenBankingConsent[], bankCode: string, scope: OpenBankingScope, nowIso: string): OpenBankingConsent | null {
  return (
    consents.find((c) => c.bankCode === bankCode && c.scopes.includes(scope) && c.revokedAtIso === null && Date.parse(c.expiresAtIso) > Date.parse(nowIso)) ?? null
  );
}

export function routeBank(input: BankRouteInput): BankRouteDecision {
  const { intent } = input;
  const bank = findBankEntry(intent.bankCode);
  if (!bank) return { rail: "UNAVAILABLE", bankCode: intent.bankCode, direction: intent.direction, needsLiveVerify: false, verification: null, reason: "This bank isn't in the catalog." };
  const base = { bankCode: bank.bankCode, direction: intent.direction, needsLiveVerify: bank.needsLiveVerify, verification: bank.verification.status };
  // A code the check didn't support (not found, or another bank's) is never handed out.
  const code = dialableCode(bank);
  if (!bank.supports.includes(intent.direction)) {
    return { ...base, rail: "UNAVAILABLE", reason: `${bank.name} isn't listed for this kind of request.` };
  }

  // 1. Open Banking, when it exists for this bank and the person consented.
  const scope = SCOPE_FOR[intent.direction];
  if (input.isOnline && scope && input.openBanking?.enabled && activeConsent(input.openBanking.consents, bank.bankCode, scope, input.openBanking.nowIso)) {
    return { ...base, rail: "OPEN_BANKING_FUTURE_ADAPTER", reason: "An active Open Banking consent covers this request." };
  }

  // 2. Licensed partner over GIP: collect from the wallet, pay the bank account from our balance.
  const api = input.api;
  if (
    input.isOnline &&
    !input.prefersApp &&
    intent.direction === "MOMO_TO_BANK" &&
    api?.momoCollection &&
    api.gipPayout &&
    api.accountNameEnquiry &&
    intent.amountGhs !== null &&
    intent.amountGhs >= api.minGhs &&
    intent.amountGhs <= api.maxGhs
  ) {
    return { ...base, rail: "LICENSED_API_GIP_RAIL", reason: "The partner collects from the wallet and pays the account over GIP, after checking the account name." };
  }

  // Approvals happen only on the bank's own USSD channel.
  if (intent.direction === "APPROVE_BANK_TO_WALLET" && code === null) {
    return { ...base, rail: "UNAVAILABLE", reason: "This bank's USSD code isn't confirmed, and approvals happen only there." };
  }

  // 3. The bank's own app, when the person asked for it or there is no confirmed USSD code.
  if (input.prefersApp || code === null) {
    const copySteps = [
      ...(intent.accountNumber ? [{ label: "Account number", value: intent.accountNumber }] : []),
      ...(intent.walletPhone ? [{ label: "Mobile money number", value: intent.walletPhone }] : []),
      ...(intent.amountGhs !== null ? [{ label: "Amount (GH₵)", value: intent.amountGhs.toFixed(2) }] : []),
      ...(intent.reference ? [{ label: "Reference", value: intent.reference }] : []),
    ];
    return {
      ...base,
      rail: "BANK_APP_ASSIST_RAIL",
      appAssist: { copySteps, androidPackages: bank.androidPackages, iosUrlSchemes: bank.iosUrlSchemes },
      reason:
        (code === null && !input.prefersApp ? "This bank's USSD code isn't confirmed, so it isn't dialled. " : "") +
        (bank.androidPackages.length + bank.iosUrlSchemes.length > 0
          ? "Opens the bank's app with the details ready to paste."
          : "The details are ready to paste; open your bank's app yourself (no verified app link for this bank yet)."),
    };
  }

  // 4. The bank's USSD: works offline, on every platform the phone can dial from.
  return {
    ...base,
    rail: "BANK_USSD_RAIL",
    mode: "open_only",
    telUrl: telUrl(code),
    reason:
      input.platform === "android"
        ? "Opens the bank's USSD code; the person goes through the bank's menu (not confirmed for automation)."
        : "Opens the phone's call screen with the bank's code; the steps are shown to copy.",
  };
}
