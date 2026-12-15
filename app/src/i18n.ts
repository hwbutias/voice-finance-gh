/**
 * UI text in English and Twi.
 *
 * ⚠️ The Twi strings are an unreviewed DRAFT. PRD §11 requires native speakers
 * to validate all terminology before any user sees it. Do not ship as-is.
 */

import { formatCedis } from "../../src/money.js";
import type { AssistantMessage } from "./voice/session";

export type Language = "en" | "tw";

const en = {
  greeting: { morning: "Good morning", afternoon: "Good afternoon", evening: "Good evening" },
  totalBalance: "Total accessible balance",
  partialTotal: "Partial total: some accounts could not be reached",
  hideBalance: "Hide balances",
  showBalance: "Show balances",
  notifications: "Notifications",
  unread: "unread",
  demoMode: "Demo Mode",
  lastSynced: "Last synced",
  showBreakdown: "Show breakdown",
  hideBreakdown: "Hide breakdown",
  connectedAccounts: "Connected accounts",
  connected: "Connected",
  unavailable: "Unavailable",
  quickActions: "Quick actions",
  send: "Send",
  request: "Request",
  withdraw: "Withdraw",
  payBills: "Pay Bills",
  smartRules: "Smart rules",
  seeAll: "See all",
  active: "Active",
  paused: "Paused",
  recentActivity: "Recent activity",
  successful: "Successful",
  pending: "Pending",
  failed: "Failed",
  nav: { home: "Home", activity: "Activity", voice: "Voice", automation: "Automation", profile: "Profile" },
  voicePrompt: "What would you like to do today?",
  language: "Language",
  loading: "Loading accounts…",
  dispute: {
    detailsTitle: "Transaction details",
    back: "Back",
    generate: "Generate Dispute Dossier",
    view: "View dispute dossier",
    checkStatus: "Check status with provider",
    open: "Dispute open",
    resolved: "Dispute resolved",
    caseNumber: "Case number",
    title: "Dispute dossier",
    intro: "This evidence package is what we send to bank or telco support.",
    internalId: "Transaction ID",
    submittedAt: "Submitted",
    status: "Status",
    retryLocked: "Retry locked",
    yes: "Yes, no duplicate sent",
    no: "No",
    evidence: (events: number, callbacks: number) => `${events} status changes · ${callbacks} provider responses`,
    technical: "Technical details (JSON)",
    copy: "Copy text",
    copied: "Copied",
    copyFailed: "Copy not available",
    download: "Download file",
    submit: "Submit dispute (demo)",
    submittedTitle: "Dispute submitted",
    notify: "We'll notify you when the provider responds. Retry stays locked so you can't be charged twice.",
    close: "Close",
  },
  voice: {
    title: "Assistant",
    close: "Close assistant",
    simulated: "Simulated voice: tap a phrase to try it",
    tryPhrase: "Try saying",
    tapToSpeak: "Tap to speak",
    listening: "Listening…",
    processing: "Working on it…",
    speaking: "Speaking…",
    micOff: "Microphone off during approval",
    cancel: "Cancel",
    detected: { en: "English", tw: "Twi", mixed: "English + Twi" },
    you: "You",
    confirmTitle: "Confirm transfer",
    amount: "Amount",
    recipient: "Recipient",
    verified: "Verified",
    mobile: "Mobile number",
    from: "From",
    to: "To",
    fee: "Transaction fee",
    total: "Total payable",
    confirmAndAuthorise: "Confirm and authorise",
    changeAmount: "Make it GH₵150",
    changeAmountSpoken: "Make it 150 cedis",
    changedNotice: "Details changed. Please review and confirm again.",
    approvalTitle: "Provider approval",
    approvalDemo: "Demo: simulated provider prompt",
    approvalBody: (provider: string, total: string, name: string) =>
      `${provider} will ask you to approve ${total} to ${name} on its own prompt on your phone.`,
    neverShared: "This app never sees, hears or stores your PIN. The microphone is off.",
    simulateApprove: "Simulate approval",
    simulateDecline: "Simulate decline",
    successTitle: "Payment successful",
    paidTo: "Paid to",
    reference: "Reference",
    newRequest: "New request",
    failedTitle: "Payment not completed",
    delayedTitle: "Settlement delayed: tracking active",
    retryLocked: "Retry is locked until the provider confirms the outcome, so you can't be charged twice.",
    timeline: "Status timeline",
    tryAgain: "Try again",
    states: {
      draft: "Draft",
      validating: "Checking details",
      recipient_verified: "Recipient verified",
      awaiting_confirmation: "Waiting for your confirmation",
      awaiting_authentication: "Waiting for provider approval",
      authorised: "Approved",
      submitted: "Sent to provider",
      processing: "Processing",
      successful: "Successful",
      failed: "Failed",
      pending: "Pending settlement",
      unknown: "Status unknown",
      cancelled: "Cancelled",
      expired: "Expired",
      reversed: "Reversed",
      disputed: "Disputed",
    },
  },
};

export type Strings = typeof en;

const tw: Strings = {
  greeting: { morning: "Maakye", afternoon: "Maaha", evening: "Maadwo" },
  totalBalance: "Wo sika nyinaa",
  partialTotal: "Ɛnyɛ ne nyinaa: yɛantumi anhu akawnt bi",
  hideBalance: "Fa sika no sie",
  showBalance: "Kyerɛ sika no",
  notifications: "Nkra",
  unread: "a wonkenkanee",
  demoMode: "Demo Mode",
  lastSynced: "Ɛberɛ a yɛhwɛɛ",
  showBreakdown: "Kyerɛ mu nsɛm",
  hideBreakdown: "Fa mu nsɛm sie",
  connectedAccounts: "Akawnt a wode aka ho",
  connected: "Ɛkɔ so",
  unavailable: "Ɛnni hɔ seesei",
  quickActions: "Nneɛma a ɛyɛ ntɛm",
  send: "Soma",
  request: "Bisa",
  withdraw: "Yi sika",
  payBills: "Tua ka",
  smartRules: "Mmara a ɛyɛ adwuma",
  seeAll: "Hwɛ ne nyinaa",
  active: "Ɛreyɛ adwuma",
  paused: "Wɔagyae kakra",
  recentActivity: "Nea woayɛ nnansa yi",
  successful: "Ɛkɔɔ yie",
  pending: "Ɛretwɛn",
  failed: "Ɛankɔ yie",
  nav: { home: "Fie", activity: "Nea woayɛ", voice: "Kasa", automation: "Mmara", profile: "Wo ho" },
  voicePrompt: "Dɛn na wopɛ sɛ woyɛ nnɛ?",
  language: "Kasa",
  loading: "Yɛrehwehwɛ akawnt…",
  dispute: {
    detailsTitle: "Sika soma no ho nsɛm",
    back: "San kɔ",
    generate: "Yɛ ntawantawa ho adansedie",
    view: "Hwɛ adansedie no",
    checkStatus: "Bisa provider no nea ɛreyɛ",
    open: "Ntawantawa no da hɔ",
    resolved: "Ntawantawa no awie",
    caseNumber: "Case nɔma",
    title: "Ntawantawa ho adansedie",
    intro: "Yɛde adansedie yi na ɛkɔ bank anaa telco boafoɔ hɔ.",
    internalId: "Sika soma nɔma",
    submittedAt: "Ɛberɛ a yɛde kɔɔ",
    status: "Tebea",
    retryLocked: "Wontumi nsan nsoma",
    yes: "Aane, yɛansan ansoma",
    no: "Daabi",
    evidence: (events: number, callbacks: number) => `Nsakraeɛ ${events} · provider mmuaeɛ ${callbacks}`,
    technical: "Nsɛm a ɛfa mfidie ho (JSON)",
    copy: "Kɔpi nsɛm no",
    copied: "Yɛakɔpi",
    copyFailed: "Wontumi nkɔpi",
    download: "Twe fael no",
    submit: "Fa ntawantawa no kɔ (demo)",
    submittedTitle: "Yɛde ntawantawa no akɔ",
    notify: "Yɛbɛka akyerɛ wo sɛ provider no bua a. Wontumi nsan nsoma, sɛnea ɛbɛyɛ a wɔrentwa wo sika mprenu.",
    close: "To mu",
  },
  voice: {
    title: "Ɔboafoɔ",
    close: "To ɔboafoɔ no mu",
    simulated: "Nne a ɛnyɛ ankasa: mia kasasin bi so",
    tryPhrase: "Ka sɛ",
    tapToSpeak: "Mia na kasa",
    listening: "Meretie…",
    processing: "Meyɛ ho adwuma…",
    speaking: "Merekasa…",
    micOff: "Microphone no adum berɛ a worepene so",
    cancel: "Gyae",
    detected: { en: "Borɔfo", tw: "Twi", mixed: "Borɔfo + Twi" },
    you: "Wo",
    confirmTitle: "Si sika soma no so dua",
    amount: "Sika dodoɔ",
    recipient: "Nea ɔbɛnya",
    verified: "Yɛahwɛ so",
    mobile: "Fon nɔma",
    from: "Efi",
    to: "Kɔ",
    fee: "Ka a wobɛtua",
    total: "Ne nyinaa",
    confirmAndAuthorise: "Si so dua na pene so",
    changeAmount: "Fa GH₵150",
    changeAmountSpoken: "Fa cedis ɔha ne aduonum",
    changedNotice: "Nsɛm no asesa. Hwɛ bio na si so dua.",
    approvalTitle: "Pene so wɔ provider no hɔ",
    approvalDemo: "Demo: provider prompt a ɛnyɛ ankasa",
    approvalBody: (provider: string, total: string, name: string) =>
      `${provider} bɛbisa wo sɛ pene ${total} a ɛrekɔ ${name} hɔ so wɔ wo fon so.`,
    neverShared: "App yi nhunu, ntie, na ɛnkora wo PIN da. Microphone no adum.",
    simulateApprove: "Yɛ sɛ worepene so",
    simulateDecline: "Yɛ sɛ wopo",
    successTitle: "Sika no kɔɔ yie",
    paidTo: "Wɔde akɔma",
    reference: "Nɔma a ɛkyerɛ",
    newRequest: "Biribi foforɔ",
    failedTitle: "Sika no ankɔ",
    delayedTitle: "Sika no akyɛ: yɛrehwɛ so",
    retryLocked: "Worentumi nsan nsoma kɔsi sɛ provider no bɛka nea ɛsii, sɛnea ɛbɛyɛ a wɔrentwa wo sika mprenu.",
    timeline: "Nea asisi",
    tryAgain: "San yɛ bio",
    states: {
      draft: "Ahyɛaseɛ",
      validating: "Yɛrehwɛ nsɛm no",
      recipient_verified: "Yɛahwɛ nea ɔbɛnya so",
      awaiting_confirmation: "Ɛretwɛn wo",
      awaiting_authentication: "Ɛretwɛn provider no",
      authorised: "Wɔapene so",
      submitted: "Yɛde akɔma provider",
      processing: "Ɛrekɔ so",
      successful: "Ɛkɔɔ yie",
      failed: "Ɛankɔ yie",
      pending: "Ɛretwɛn",
      unknown: "Yɛnnim nea ɛsii",
      cancelled: "Yɛagyae",
      expired: "Ne berɛ atwam",
      reversed: "Wɔde asan aba",
      disputed: "Wɔde akɔ ntawantawa mu",
    },
  },
};

export const STRINGS: Record<Language, Strings> = { en, tw };

/** Ghana is on UTC+0 all year (Africa/Accra). */
export function partOfDay(now: Date): keyof Strings["greeting"] {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone: "Africa/Accra" }).format(now),
  );
  if (hour < 12) return "morning";
  if (hour < 17) return "afternoon";
  return "evening";
}

export function formatTime(iso: string): string {
  return new Intl.DateTimeFormat("en-GH", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Africa/Accra",
  }).format(new Date(iso));
}

/** Turn an assistant message into text in the chosen language (Twi: unreviewed draft). */
export function assistantText(message: AssistantMessage, language: Language): string {
  const en = language === "en";
  switch (message.kind) {
    case "clarify_recipient":
      return en
        ? `I found ${message.count} contacts called ${message.name}. Which one?`
        : `Mahu nnipa ${message.count} a wɔfrɛ wɔn ${message.name}. Hwan na wopɛ?`;
    case "confirm_summary":
      return en
        ? `Send ${formatCedis(message.amount)} to ${message.recipientName} on ${message.network}? The fee is ${formatCedis(message.fee)}.`
        : `Memfa ${formatCedis(message.amount)} nkɔma ${message.recipientName} wɔ ${message.network} so? Ka no yɛ ${formatCedis(message.fee)}.`;
    case "details_changed":
      return en
        ? "The amount changed, so I got a new quote. Please check it and confirm again."
        : "Sika dodoɔ no asesa, enti manya ka foforɔ. Hwɛ bio na si so dua.";
    case "auth_started":
      return en
        ? `Approve the payment on the ${message.providerName} prompt. I've turned the microphone off.`
        : `Pene so wɔ ${message.providerName} prompt no so. Mayi microphone no adum.`;
    case "success":
      return en
        ? `Done. ${formatCedis(message.total)} paid to ${message.recipientName}. The provider has confirmed it.`
        : `Ɛkɔɔ yie. Wɔde ${formatCedis(message.total)} akɔma ${message.recipientName}. Provider no asi so dua.`;
    case "delayed":
      return en
        ? "The money left your account but hasn't arrived yet. I'm tracking it with a reference number. Please don't send it again."
        : "Sika no afi wo akawnt mu nanso ennuruu hɔ ɛ. Yɛrehwɛ so. Nsan nsoma bio.";
    case "cancelled":
      return en ? "Cancelled. Nothing was sent." : "Yɛagyae. Sika biara ankɔ.";
    case "still_pending":
      return en
        ? "I checked with the provider: it's still not settled. Retry stays locked so you aren't charged twice."
        : "Mabisa provider no: ɛnnya mmaeɛ. Worentumi nsan nsoma, sɛnea ɛbɛyɛ a wɔrentwa wo sika mprenu.";
    case "dispute_submitted":
      return en
        ? `Dispute submitted. Your case number is ${message.caseId}. I'll tell you when the provider responds.`
        : `Yɛde ntawantawa no akɔ. Wo case nɔma ne ${message.caseId}. Mɛka akyerɛ wo sɛ provider no bua a.`;
    case "failed":
      return failureText(message.reason, en);
  }
}

function failureText(reason: string, en: boolean): string {
  const texts: Record<string, [string, string]> = {
    declined: ["The payment was declined on the provider prompt. No money was sent.", "Wopoo no wɔ provider prompt no so. Sika biara ankɔ."],
    failed: ["The provider says the payment failed. No money left your account.", "Provider no se ɛankɔ yie. Sika biara amfi wo akawnt mu."],
    refunded: [
      "The provider confirmed the payment failed and returned the money to your account. You can try again.",
      "Provider no asi so dua sɛ ɛankɔ yie, na ɛde sika no asan aba wo akawnt mu. Wobɛtumi asan ayɛ bio.",
    ],
    not_understood: ["Sorry, I didn't understand that. Please try again.", "Kafra, mante aseɛ. San ka bio."],
    no_contact: ["I couldn't find that contact on your phone.", "Mannhu saa onipa no wɔ wo fon mu."],
    recipient_not_found: ["I couldn't verify a registered name for that number, so I stopped.", "Mantumi anhu din a ɛwɔ saa nɔma no so, enti magyae."],
    insufficient_funds: ["Your balance isn't enough for the amount plus the fee.", "Wo sika nnɔɔso mma sika no ne ka no."],
    provider_unavailable: ["The provider is unavailable right now. Nothing was sent.", "Provider no nni hɔ seesei. Sika biara ankɔ."],
  };
  const pair = texts[reason] ?? ["Something went wrong. Nothing was sent.", "Biribi ankɔ yie. Sika biara ankɔ."];
  return en ? pair[0] : pair[1];
}
