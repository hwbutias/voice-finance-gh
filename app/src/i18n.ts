/**
 * UI text in English and Twi.
 *
 * ⚠️ The Twi strings are an unreviewed DRAFT. PRD §11 requires native speakers
 * to validate all terminology before any user sees it. Do not ship as-is.
 */

import { formatCedis, type Pesewas } from "../../src/money.js";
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
  typeEntry: "Type a request instead",
  onboarding: {
    demo: "Demo sign-up: no real SMS, no real accounts",
    step: (n: number, of: number) => `Step ${n} of ${of}`,
    back: "Back",
    next: "Continue",
    welcomeTitle: "Your financial assistant",
    welcomeBody: "Send money, check balances and set up smart rules across your Mobile Money and bank accounts, by voice or text, in English or Twi.",
    welcomePoints: [
      "You always confirm before money moves.",
      "Your PIN stays with your provider. We never ask for it.",
      "Your money stays with your bank or wallet.",
    ],
    start: "Get started",
    languageTitle: "Choose your language",
    languageBody: "You can change this at any time.",
    phoneTitle: "Your phone number",
    phoneBody: "We'll send a code to check this number is yours.",
    phoneLabel: "Ghana mobile number",
    phoneInvalid: "Enter a valid Ghana mobile number, e.g. 024 412 3456.",
    sendCode: "Send code",
    codeTitle: "Enter the code",
    codeBody: (phone: string) => `We sent a 6-digit code to ${phone}.`,
    codeDemo: (code: string) => `Demo: no SMS is sent. Your code is ${code}.`,
    codeNote: "This code only signs you in to this app. It is never your Mobile Money PIN or a bank code.",
    codeLabel: "6-digit code",
    codeWrong: "That code isn't right. Please check and try again.",
    codeExpired: "That code has expired. Send a new one.",
    codeLocked: "Too many tries. Send a new code.",
    resend: "Send a new code",
    verify: "Verify",
    modeTitle: "How will you use the app?",
    modes: {
      individual: ["Personal", "Send, receive and manage your own money."],
      agent: ["Mobile Money agent", "Cash-in, cash-out, float and reconciliation."],
      business: ["Business", "Sales, expenses and invoices. Coming in a later step."],
    } as Record<"individual" | "agent" | "business", [string, string]>,
    privacyTitle: "Privacy and terms",
    privacyPoints: [
      "We only use your data to provide the service, and you can ask us to delete it.",
      "Voice recordings are not kept. Only the text of your request is used.",
      "Your contact list is never uploaded. Names are matched on your phone.",
      "Payments are approved on your provider's own screen, never in this app.",
    ],
    privacyDraft: "The full privacy policy and terms still need to be written with legal advice. This is a summary for the demo.",
    agree: "I have read and agree to the privacy policy and terms",
    permissionsTitle: "Permissions",
    permissionsBody: "Both are optional. You can change them later.",
    micTitle: "Microphone",
    micBody: "Speak instead of typing. Your browser turns speech into text; in Chrome the audio goes to Google for this. We never keep recordings.",
    contactsTitle: "Contacts",
    contactsBody: "Say “Send Ama 20 cedis” instead of a number. Names are matched on your phone and never uploaded. (Demo contacts.)",
    allow: "Allow",
    allowed: "Allowed",
    notNow: "Not now",
    finish: "Finish",
    doneTitle: "You're all set",
    doneBody: "This is a demo with simulated accounts. No real money moves.",
    open: "Open the app",
    restart: "Restart onboarding",
  },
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
  agent: {
    mode: "Agent Mode",
    title: "Agent dashboard",
    switchToPersonal: "Personal",
    discreet: "Discreet mode",
    discreetOn: "Customer details hidden. Spoken readouts go to headphones only.",
    discreetOff: "Customer details visible on screen.",
    discreetServer: "Numbers from the server always arrive masked.",
    networks: "Network",
    all: "All",
    float: "Electronic float",
    cash: "Physical cash",
    cashNote: "All networks",
    commissions: "Today's commissions",
    commissionsNote: (count: number) => `${count} completed today`,
    reconciliation: "Reconciliation",
    recStatus: { balanced: "Balanced", variance: "Difference found", incomplete: "Incomplete", none: "Not run today" },
    run: "Reconcile now",
    lowFloat: (network: string, amount: string) => `${network} float is low: ${amount} left`,
    cashIn: "Cash-In",
    cashOut: "Cash-Out",
    cashInHint: "Customer deposits cash",
    cashOutHint: "Customer withdraws cash",
    deposits: "Deposits",
    withdrawals: "Withdrawals",
    today: "Today",
    transactions: "Today's transactions",
    noTransactions: "No transactions on this network today.",
    kind: { cash_in: "Cash-In", cash_out: "Cash-Out" },
    status: { pending: "Pending", confirmed: "Confirmed", failed: "Failed" },
    hiddenCustomer: "Customer",
    pendingCashOut: "Do not release cash until confirmed",
    pendingCashIn: "Waiting for the network to confirm",
    commission: "Commission",
    sheet: {
      network: "Network",
      customer: "Customer's number",
      amount: "Amount (GH₵)",
      floatAfter: (network: string, from: string, to: string) => `${network} float available: ${from} → ${to}`,
      cashAfter: (from: string, to: string) => `Cash available: ${from} → ${to}`,
      afterNote: "Available amounts leave out pending transactions. Balances change only when the network confirms.",
      cashInNote: (network: string) => `You approve on the ${network} prompt. We never ask for your PIN.`,
      cashOutNote: "The customer approves on their own phone. Hand over cash only after confirmation.",
      submit: "Send to network",
      cancel: "Cancel",
      invalidAmount: "Enter an amount like 200 or 200.50",
    },
    rec: {
      title: "Reconcile today",
      intro: "Count the cash in the drawer. We compare it, and each network's float, with your records.",
      counted: "Cash counted (GH₵)",
      run: "Run reconciliation",
      expected: "Records",
      reported: "Network says",
      counted2: "Counted",
      unreachable: "Couldn't reach",
      pending: (n: number) => `${n} transaction(s) still pending: they may explain a difference.`,
      close: "Done",
    },
    demoRates: "Demo commission rates: real rates depend on network agreements.",
  },
  automation: {
    title: "Smart automation",
    intro: "Rules move money only after you approve them. You can pause any rule at any time.",
    pauseAll: "Pause all rules",
    create: "Create rule",
    empty: "No rules yet.",
    status: { draft: "Draft", active: "Active", paused: "Paused", suspended: "Suspended" },
    sweep: "Auto-sweep excess",
    feeFromTransfer: "Fee comes out of the swept amount",
    feeFromSource: "Fee is paid on top, from the source account",
    approvedUntil: (date: string) => `Approved until ${date}`,
    dailyLimitLine: (amount: string) => `Moves at most ${amount} a day`,
    noLimit: "No daily limit yet: needed before it can be turned on",
    notApproved: "Not approved yet: nothing will move",
    suspendedNote: "The approval expired, so this rule stopped. Approve it again to restart it.",
    pause: "Pause",
    resume: "Resume",
    turnOn: "Approve and turn on",
    edit: "Edit",
    delete: "Delete",
    confirmDelete: "Delete this rule? Its history is kept.",
    cancel: "Cancel",
    balances: "Demo balances",
    history: "History",
    noHistory: "Nothing has happened yet.",
    log: {
      incoming: (amount: string, account: string) => `${amount} arrived in ${account}`,
      planned: (rule: string, amount: string, fee: string, to: string) => `${rule}: moved ${amount} to ${to} (fee ${fee})`,
      plannedNotSent: (rule: string, amount: string, fee: string, to: string) =>
        `${rule}: will move ${amount} to ${to} (fee ${fee}). Planned, not sent yet`,
      sweepWaiting: (rule: string, amount: string, fee: string, to: string) =>
        `${rule}: sending ${amount} to ${to} (fee ${fee}). Waiting for the network to confirm`,
      sweepNotSent: (rule: string, amount: string, to: string, reason: string) => `${rule}: didn't move ${amount} to ${to}. ${reason}`,
      skipped: (rule: string, reason: string) => `${rule}: nothing moved. ${reason}`,
      duplicate: "Same notification received again: ignored, nothing moved twice",
      activated: (rule: string) => `${rule} approved and turned on`,
      paused: (rule: string) => `${rule} paused`,
      resumed: (rule: string) => `${rule} resumed`,
      deleted: (rule: string) => `${rule} deleted`,
      edited: (rule: string) => `${rule} changed: switched off until approved again`,
      paused_all: "All rules paused",
    },
    sweepReasons: {
      rule_not_active: "The rule was paused before it could send.",
      rule_deleted: "The rule was deleted before it could send.",
      no_mandate: "The rule has no standing approval. Approve it again.",
      mandate_expired: "The standing approval has ended. Approve the rule again.",
      mandate_not_found: "The provider no longer has the standing approval. Approve the rule again.",
      mandate_limit_exceeded: "More than the standing approval allows.",
      insufficient_funds: "Not enough money for the amount plus fee.",
      fee_changed: "The provider's fee changed, so nothing was sent.",
      account_missing: "One of the accounts is no longer linked.",
      account_not_found: "The provider couldn't find one of the accounts.",
      failed: "The provider couldn't complete it. No money moved.",
    },
    reasons: {
      nothing_to_send: "The balance is not above the limit.",
      below_minimum: "Too small to be worth the fee.",
      daily_limit_reached: "Daily limit reached.",
      fee_exceeds_excess: "The fee would be more than the amount.",
      mandate_expired: "The approval has expired.",
    },
    editor: {
      newTitle: "New rule",
      editTitle: "Edit rule",
      name: "Rule name",
      from: "Keep a limit on",
      to: "Send the extra to",
      keep: "Keep at most (GH₵)",
      fee: "Who pays the fee",
      preview: "Preview",
      previewIntro: "What would happen when money arrives:",
      now: (balance: string) => `Right now (balance ${balance})`,
      scenario: (start: string, incoming: string) => `Has ${start}, receives ${incoming}`,
      sends: (amount: string, fee: string, to: string) => `Sends ${amount} to ${to}, fee ${fee}`,
      keeps: (amount: string) => `Keeps ${amount}`,
      nothing: "Nothing moves",
      saveDraft: "Save as draft",
      approveNote: (provider: string) =>
        `Turning it on asks ${provider} for a standing approval (mandate). In this demo it is approved instantly. You will never be asked for your PIN here.`,
      editWarning: "Saving changes switches this rule off until you approve it again.",
      invalidAmount: "Enter an amount like 1,000 or 1000.50",
      dailyLimit: "Daily limit (GH₵)",
      dailyLimitHint: "The most it can move in one day. Needed before you can turn the rule on.",
    },
  },
  voice: {
    title: "Assistant",
    close: "Close assistant",
    simulated: "Simulated voice: tap a phrase to try it",
    typeLabel: "Type a request",
    typePlaceholder: "e.g. Send Ama 20 cedis",
    typeSend: "Send to assistant",
    typeHint: "The assistant prepares it; you still check and confirm.",
    typeNeedsApi: "Typing needs the Dev API server with the assistant switched on.",
    typeDemoRules: "Demo understanding: simple keyword rules, not AI. Amounts as digits.",
    micReal: "Real microphone · English only for now.",
    micScripted: "The microphone plays demo phrases here.",
    micTurnOff: "Turn off voice",
    correctLabel: "Change the amount",
    correctPlaceholder: "e.g. make it 150 cedis",
    correctHint: "You'll get a new fee and confirm again. To change the person or account, cancel.",
    balanceUnavailable: "Balance unavailable",
    muteReplies: "Mute spoken replies",
    unmuteReplies: "Read replies aloud",
    consentTitle: "Use your voice?",
    consentBody: [
      "Your browser turns your speech into text. In Chrome, the audio goes to Google to do this.",
      "We never receive or keep recordings. Only the text is used to prepare your request.",
      "The microphone turns off while you approve a payment. Never say a PIN, password or code.",
      "English only for now. You can turn voice off at any time.",
    ],
    consentAllow: "Allow microphone",
    consentLater: "Not now, I'll type",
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
    changeAmount: "Change amount",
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
  typeEntry: "Kyerɛw deɛ wopɛ mmom",
  onboarding: {
    demo: "Nhwɛsoɔ: SMS ankasa biara nni hɔ, akawnt ankasa biara nni hɔ",
    step: (n: number, of: number) => `Anammɔn ${n} wɔ ${of} mu`,
    back: "San w'akyi",
    next: "Toa so",
    welcomeTitle: "Wo sika ho boafoɔ",
    welcomeBody: "Soma sika, hwɛ wo sika dodoɔ, na yɛ mmara wɔ wo Mobile Money ne bank akawnt so, wɔ kasa anaa nkyerɛwee mu, Borɔfo anaa Twi.",
    welcomePoints: [
      "Wo ara na wosi so dua ansa na sika atu.",
      "Wo PIN tena wo provider nkyɛn. Yɛmmisa da.",
      "Wo sika tena wo bank anaa wallet mu.",
    ],
    start: "Fi aseɛ",
    languageTitle: "Paw wo kasa",
    languageBody: "Wobɛtumi asesa berɛ biara.",
    phoneTitle: "Wo fon nɔma",
    phoneBody: "Yɛbɛsoma code de ahwɛ sɛ nɔma yi yɛ wo dea.",
    phoneLabel: "Ghana fon nɔma",
    phoneInvalid: "Kyerɛw Ghana fon nɔma pa, sɛ 024 412 3456.",
    sendCode: "Soma code",
    codeTitle: "Kyerɛw code no",
    codeBody: (phone: string) => `Yɛasoma code a ɛwɔ nɔma 6 akɔ ${phone}.`,
    codeDemo: (code: string) => `Nhwɛsoɔ: yɛnsomaa SMS. Wo code ne ${code}.`,
    codeNote: "Code yi de wo kɔ app yi mu nko ara. Ɛnyɛ wo Mobile Money PIN anaa bank code da.",
    codeLabel: "Code a ɛwɔ nɔma 6",
    codeWrong: "Code no nteɛ. Hwɛ na san yɛ bio.",
    codeExpired: "Code no atwam. Soma foforɔ.",
    codeLocked: "Woayɛ no mpɛn bebree. Soma code foforɔ.",
    resend: "Soma code foforɔ",
    verify: "Hwɛ mu",
    modeTitle: "Ɛdeɛn na wode app no bɛyɛ?",
    modes: {
      individual: ["Wo ankasa", "Soma, gye, na hwɛ wo ankasa sika so."],
      agent: ["Mobile Money agent", "Cash-in, cash-out, float ne akontaabu."],
      business: ["Adwuma", "Nneɛma a wotɔn, ka ne invoice. Ɛreba akyiri yi."],
    } as Record<"individual" | "agent" | "business", [string, string]>,
    privacyTitle: "Kokoam nsɛm ne mmara",
    privacyPoints: [
      "Yɛde wo nsɛm yɛ adwuma no nko ara, na wobɛtumi ama yɛapepa.",
      "Yɛnkora nne so. Wo asɛm no nkyerɛwee nko ara na yɛde di dwuma.",
      "Yɛmfa wo contacts nkɔ baabiara. Yɛhwehwɛ din wɔ wo fon so.",
      "Wopene sika soma so wɔ wo provider ankasa screen so, ɛnyɛ app yi mu da.",
    ],
    privacyDraft: "Ɛsɛ sɛ mmaranimfoɔ boa ma yɛkyerɛw kokoam nsɛm ne mmara no nyinaa. Yei yɛ tiawa ma nhwɛsoɔ no.",
    agree: "Makenkan na mapene kokoam nsɛm ne mmara no so",
    permissionsTitle: "Kwan a wobɛma",
    permissionsBody: "Ɛnhia sɛ woma. Wobɛtumi asesa akyiri yi.",
    micTitle: "Microphone",
    micBody: "Kasa mmom sen sɛ wobɛkyerɛw. Wo browser dane wo kasa yɛ no nkyerɛwee; wɔ Chrome mu nne no kɔ Google hɔ. Yɛnkora nne so da.",
    contactsTitle: "Contacts",
    contactsBody: "Ka “Fa cedis 20 kɔma Ama” mmom sen nɔma. Yɛhwehwɛ din wɔ wo fon so na yɛmfa nkɔ baabiara. (Nhwɛsoɔ contacts.)",
    allow: "Ma kwan",
    allowed: "Wode kwan ama",
    notNow: "Ɛnnɛ deɛ, daabi",
    finish: "Wie",
    doneTitle: "Biribiara asiesie",
    doneBody: "Yei yɛ nhwɛsoɔ a akawnt nyɛ ankasa. Sika ankasa biara ntu.",
    open: "Bue app no",
    restart: "Fi onboarding no ase bio",
  },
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
  // DRAFT Twi: needs native-speaker review.
  agent: {
    mode: "Agent Mode",
    title: "Agent nhwɛsoɔ",
    switchToPersonal: "Me ankasa",
    discreet: "Kokoam mode",
    discreetOn: "Yɛde customer nsɛm asie. Nea yɛka no kɔ headphones mu nko ara.",
    discreetOff: "Customer nsɛm da adi wɔ screen so.",
    discreetServer: "Nɔma a efi server no so no, wɔakata so daa.",
    networks: "Network",
    all: "Ne nyinaa",
    float: "Electronic float",
    cash: "Sika a ɛwɔ nsa mu",
    cashNote: "Network nyinaa",
    commissions: "Ɛnnɛ commission",
    commissionsNote: (count: number) => `${count} na ɛwiee ɛnnɛ`,
    reconciliation: "Nkontabuo",
    recStatus: { balanced: "Ɛhyia", variance: "Nsonsonoeɛ wɔ hɔ", incomplete: "Ɛnwiee", none: "Wonyɛɛ ɛnnɛ" },
    run: "Bu nkontaa seesei",
    lowFloat: (network: string, amount: string) => `${network} float so retew: ${amount} na aka`,
    cashIn: "Cash-In",
    cashOut: "Cash-Out",
    cashInHint: "Customer de sika to mu",
    cashOutHint: "Customer yi sika",
    deposits: "Nea wɔde too mu",
    withdrawals: "Nea wɔyii",
    today: "Ɛnnɛ",
    transactions: "Ɛnnɛ dwumadie",
    noTransactions: "Dwumadie biara nni network yi so ɛnnɛ.",
    kind: { cash_in: "Cash-In", cash_out: "Cash-Out" },
    status: { pending: "Ɛretwɛn", confirmed: "Wɔapene so", failed: "Ɛankɔ yie" },
    hiddenCustomer: "Customer",
    pendingCashOut: "Mmfa sika mma kosi sɛ wɔbɛpene so",
    pendingCashIn: "Yɛretwɛn network no ma ɔnpene so",
    commission: "Commission",
    sheet: {
      network: "Network",
      customer: "Customer no nɔma",
      amount: "Sika dodoɔ (GH₵)",
      floatAfter: (network: string, from: string, to: string) => `${network} float a wobɛtumi de adi dwuma: ${from} → ${to}`,
      cashAfter: (from: string, to: string) => `Sika a wobɛtumi de adi dwuma: ${from} → ${to}`,
      afterNote: "Yɛnkan nea ɛretwɛn no. Sika no sesa bere a network no apene so nko ara.",
      cashInNote: (network: string) => `Wopene so wɔ ${network} prompt no so. Yɛremmisa wo PIN da.`,
      cashOutNote: "Customer no pene so wɔ ne fon so. Fa sika ma no bere a wɔapene so akyi nko ara.",
      submit: "Fa kɔ network no so",
      cancel: "Gyae",
      invalidAmount: "Kyerɛw sika te sɛ 200 anaa 200.50",
    },
    rec: {
      title: "Bu ɛnnɛ nkontaa",
      intro: "Kan sika a ɛwɔ drawer no mu. Yɛde toto wo nkrataa ne network biara float ho.",
      counted: "Sika a wokan (GH₵)",
      run: "Bu nkontaa",
      expected: "Nkrataa",
      reported: "Network ka sɛ",
      counted2: "Nea wokan",
      unreachable: "Yɛantumi anhu",
      pending: (n: number) => `Dwumadie ${n} da so retwɛn: ebia ɛno na ɛde nsonsonoeɛ no ba.`,
      close: "Ɛyɛ",
    },
    demoRates: "Demo commission: nea ɛyɛ ampa no gyina network nhyehyɛe so.",
  },
  // DRAFT Twi: needs native-speaker review. Engine error messages are still English.
  automation: {
    title: "Sika mmara a ɛyɛ ne ho adwuma",
    intro: "Mmara no mfa sika nkɔ baabiara gye sɛ wopene so. Wobɛtumi agyae biara bere biara.",
    pauseAll: "Gyae mmara nyinaa",
    create: "Yɛ mmara foforo",
    empty: "Mmara biara nni hɔ.",
    status: { draft: "Ɛnyɛ krado", active: "Ɛreyɛ adwuma", paused: "Wɔagyae kakra", suspended: "Wɔasiw ano" },
    sweep: "Fa nea ɛboro so kɔ",
    feeFromTransfer: "Ka no fi sika a ɛrekɔ no mu",
    feeFromSource: "Ka no fi akawnt a sika fi mu no so",
    approvedUntil: (date: string) => `Wopene so kosi ${date}`,
    dailyLimitLine: (amount: string) => `Ɛde ${amount} pɛ na ɛbɛkɔ da koro`,
    noLimit: "Da biara anohyeto nni hɔ: ɛho hia ansa na woasɔ no",
    notApproved: "Wonnya mpenee so: biribiara renkɔ",
    suspendedNote: "Ɔpene no bere atwam, enti mmara no agyina. Pene so bio na ɛnkɔ so.",
    pause: "Gyae kakra",
    resume: "Toa so",
    turnOn: "Pene so na sɔ no",
    edit: "Sesa",
    delete: "Yi fi hɔ",
    confirmDelete: "Yi mmara yi fi hɔ? Nea abɛsi no da so wɔ hɔ.",
    cancel: "Gyae",
    balances: "Demo sika a ɛwɔ akawnt mu",
    history: "Nea abɛsi",
    noHistory: "Biribiara nnya nsii.",
    log: {
      incoming: (amount: string, account: string) => `${amount} aba ${account} mu`,
      planned: (rule: string, amount: string, fee: string, to: string) => `${rule}: ɛde ${amount} akɔ ${to} (ka ${fee})`,
      plannedNotSent: (rule: string, amount: string, fee: string, to: string) =>
        `${rule}: ɛbɛde ${amount} akɔ ${to} (ka ${fee}). Yɛahyehyɛ, nanso ɛnkɔɔ ɛ`,
      sweepWaiting: (rule: string, amount: string, fee: string, to: string) =>
        `${rule}: ɛde ${amount} rekɔ ${to} (ka ${fee}). Yɛretwɛn network no ma ɔnsi so dua`,
      sweepNotSent: (rule: string, amount: string, to: string, reason: string) => `${rule}: ${amount} ankɔ ${to}. ${reason}`,
      skipped: (rule: string, reason: string) => `${rule}: sika biara ankɔ. ${reason}`,
      duplicate: "Nkra koro no ara aba bio: yɛampɛ, sika ankɔ mprenu",
      activated: (rule: string) => `Wopenee ${rule} so na ɛreyɛ adwuma`,
      paused: (rule: string) => `Wɔagyae ${rule} kakra`,
      resumed: (rule: string) => `${rule} atoa so`,
      deleted: (rule: string) => `Wɔayi ${rule} afi hɔ`,
      edited: (rule: string) => `Wɔasesa ${rule}: agyina kosi sɛ wobɛpene so bio`,
      paused_all: "Wɔagyae mmara nyinaa",
    },
    sweepReasons: {
      rule_not_active: "Wɔgyinaa mmara no ansa na ɛresoma.",
      rule_deleted: "Wɔpopaa mmara no ansa na ɛresoma.",
      no_mandate: "Mmara no nni daa pene. Pene so bio.",
      mandate_expired: "Daa pene no aba awieeɛ. Pene mmara no so bio.",
      mandate_not_found: "Provider no nni daa pene no bio. Pene mmara no so bio.",
      mandate_limit_exceeded: "Ɛboro nea daa pene no ma kwan.",
      insufficient_funds: "Sika a ɛwɔ hɔ no nnɔɔso mma sika no ne ka no.",
      fee_changed: "Provider no ka no asesa, enti biribiara ankɔ.",
      account_missing: "Akawnt no baako nni hɔ bio.",
      account_not_found: "Provider no anhunu akawnt no baako.",
      failed: "Provider no antumi anwie. Sika biara ankɔ.",
    },
    reasons: {
      nothing_to_send: "Sika no mmoroo anohyeto no so.",
      below_minimum: "Ɛsua dodo sɛ wobetua ka.",
      daily_limit_reached: "Da koro anohyeto no aso.",
      fee_exceeds_excess: "Ka no bɛboro sika no so.",
      mandate_expired: "Ɔpene no bere atwam.",
    },
    editor: {
      newTitle: "Mmara foforo",
      editTitle: "Sesa mmara",
      name: "Mmara no din",
      from: "Fa anohyeto to",
      to: "Fa nea ɛboro so kɔ",
      keep: "Kora nea ɛnboro (GH₵)",
      fee: "Hena na ɔtua ka no",
      preview: "Hwɛ kan",
      previewIntro: "Nea ɛbɛsi sɛ sika ba a:",
      now: (balance: string) => `Seesei (sika ${balance})`,
      scenario: (start: string, incoming: string) => `Ɔwɔ ${start}, onya ${incoming}`,
      sends: (amount: string, fee: string, to: string) => `Ɛde ${amount} kɔ ${to}, ka ${fee}`,
      keeps: (amount: string) => `Ɛkora ${amount}`,
      nothing: "Biribiara nnkɔ",
      saveDraft: "Kora sɛ draft",
      approveNote: (provider: string) =>
        `Sɛ wosɔ a, yɛbisa ${provider} sɛ ɔmpene so daa (mandate). Demo yi mu no, ɛpene so ntɛm. Yɛremmisa wo PIN wɔ ha da.`,
      editWarning: "Sɛ wokora nsakrae no a, mmara no bɛgyina kosi sɛ wobɛpene so bio.",
      invalidAmount: "Kyerɛw sika te sɛ 1,000 anaa 1000.50",
      dailyLimit: "Da biara anohyeto (GH₵)",
      dailyLimitHint: "Sika dodoɔ a ɛbɛtumi akɔ da koro. Ɛho hia ansa na woasɔ mmara no.",
    },
  },
  voice: {
    title: "Ɔboafoɔ",
    close: "To ɔboafoɔ no mu",
    simulated: "Nne a ɛnyɛ ankasa: mia kasasin bi so",
    typeLabel: "Kyerɛw deɛ wopɛ",
    typePlaceholder: "Sɛ nhwɛsoɔ: Fa sidi 20 kɔma Ama",
    typeSend: "Fa kɔma ɔboafoɔ no",
    typeHint: "Ɔboafoɔ no bɛsiesie; wo ara na wobɛhwɛ na woasi so dua.",
    typeNeedsApi: "Kyerɛw hia Dev API server a ɔboafoɔ no wɔ so.",
    typeDemoRules: "Nhwɛsoɔ: nsɛmfua kakra na ɛte aseɛ, ɛnyɛ AI. Kyerɛw sika dodoɔ no wɔ nɔma mu.",
    micReal: "Microphone ankasa · Borɔfo nko ara seesei.",
    micScripted: "Microphone no bɔ nhwɛsoɔ kasasin wɔ ha.",
    micTurnOff: "Dum kasa",
    correctLabel: "Sesa sika dodoɔ no",
    correctPlaceholder: "Sɛ nhwɛsoɔ: fa cedis 150",
    correctHint: "Wobɛnya ka foforɔ na woasi so dua bio. Sɛ wopɛ sɛ wosesa onipa anaa akawnt a, gyae.",
    balanceUnavailable: "Yɛntumi nhu sika no",
    muteReplies: "Dum nne a ɛka nsɛm no",
    unmuteReplies: "Kenkan mmuaeɛ no dendeenden",
    consentTitle: "Wopɛ sɛ wode wo nne di dwuma?",
    consentBody: [
      "Wo browser dane wo kasa yɛ no nkyerɛwee. Wɔ Chrome mu, nne no kɔ Google hɔ.",
      "Yɛnnye nne no na yɛnkora so da. Nkyerɛwee no nko ara na yɛde siesie deɛ wopɛ.",
      "Microphone no dum berɛ a worepene sika soma so. Nka wo PIN, password anaa code da.",
      "Borɔfo nko ara seesei. Wobɛtumi adum kasa berɛ biara.",
    ],
    consentAllow: "Ma microphone kwan",
    consentLater: "Ɛnnɛ deɛ, mɛkyerɛw",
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
    changeAmount: "Sesa sika dodoɔ",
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
    case "need_details": {
      const amount = message.missing.includes("amount");
      const recipient = message.missing.includes("recipient");
      if (amount && recipient) return en ? "How much, and to whom? For example: “Send Ama 20 cedis”." : "Sɛn, na hwan na wopɛ sɛ wode kɔma? Sɛ nhwɛsoɔ: “Fa sidi 20 kɔma Ama”.";
      if (amount) return en ? "How much should I send? Please type the request again with the amount." : "Sɛn na memfa nkɔ? Kyerɛw bio na fa sika dodoɔ no ka ho.";
      return en ? "Who should I send it to? Please type the request again with a name or number." : "Hwan na memfa nkɔma no? Kyerɛw bio na fa din anaa nɔma ka ho.";
    }
    case "only_transfers":
      return en
        ? "By typing, I can send money and check balances for now. Other tasks are on the Home screen."
        : "Seesei de, sɛ wokyerɛw a, metumi asoma sika na mahwɛ wo sika dodoɔ. Nneɛma foforɔ wɔ Home so.";
    case "assistant_error":
      return assistantErrorText(message.error, en);
    case "choose_account":
      return en
        ? `Which account should I send ${formatCedis(message.amount)} from?`
        : `Akawnt bɛn mu na memfi mfa ${formatCedis(message.amount)}?`;
    case "correction_unclear":
      return en
        ? "Tell me the new amount, for example “make it 150 cedis”. To change the person or account, cancel and start again."
        : "Ka sika dodoɔ foforɔ no, sɛ nhwɛsoɔ “fa cedis 150”. Sɛ wopɛ sɛ wosesa onipa anaa akawnt no a, gyae na fi aseɛ bio.";
    case "contacts_off":
      return en
        ? `I can't look up ${message.name} because contacts are off. Please give their phone number instead, or turn contacts on in your settings.`
        : `Mentumi nhwehwɛ ${message.name} efisɛ contacts adum. Ma me ne fon nɔma, anaa bue contacts wɔ wo settings mu.`;
    case "same_amount":
      return en ? "That's the amount already on the card." : "Saa sika dodoɔ no na ɛwɔ kaad no so dada.";
    case "secret_warning":
      return en
        ? "Never share your PIN, password or codes, not even with me. I didn't send that anywhere. You'll approve payments on your provider's own screen."
        : "Mma obiara wo PIN, password anaa code, mpo me. Mamfa no ankɔ baabiara. Wobɛpene so wɔ wo provider no ankasa screen so.";
    case "say_again":
      return en ? "Sorry, I wasn't sure I heard that right. Please say it again." : "Kafra, mante no yie. San ka bio.";
    case "mic_problem": {
      const texts: Record<string, [string, string]> = {
        not_allowed: ["The microphone is blocked. Allow it in your browser, or type your request instead.", "Wɔasiw microphone no kwan. Ma kwan wɔ wo browser mu, anaa kyerɛw deɛ wopɛ."],
        no_speech: ["I didn't hear anything. Tap the microphone and try again.", "Mante hwee. Mia microphone no so na san ka bio."],
        unsupported: ["This browser can't do speech recognition. Please type your request.", "Browser yi ntumi nte kasa. Kyerɛw deɛ wopɛ."],
        failed: ["Speech recognition isn't working right now. Please type your request.", "Kasa-tie nnyɛ adwuma seesei. Kyerɛw deɛ wopɛ."],
      };
      const pair = texts[message.problem] ?? texts.failed!;
      return en ? pair[0] : pair[1];
    }
    case "balances": {
      const shown = (a: Pesewas | null) => (a === null ? (en ? "couldn't reach it" : "yɛantumi anhu") : formatCedis(a));
      const list = message.lines.map((l) => `${l.name}: ${shown(l.available)}`).join(" · ");
      const missing = message.lines.some((l) => l.available === null);
      if (message.lines.length === 1) return `${list}.`;
      const total = message.total === null ? "" : en ? ` Total: ${formatCedis(message.total)}${missing ? " (not counting the account I couldn't reach)" : ""}.` : ` Ne nyinaa: ${formatCedis(message.total)}${missing ? " (akawnt a yɛantumi anhu no nka ho)" : ""}.`;
      return `${en ? "Your balances" : "Wo sika"}: ${list}.${total}`;
    }
  }
}

function assistantErrorText(error: string, en: boolean): string {
  const texts: Record<string, [string, string]> = {
    assistant_unclear: ["I couldn't understand that safely. Please say it another way, or tap a phrase.", "Mante aseɛ yie. Kyerɛw no ɔkwan foforɔ so, anaa mia kasasin bi so."],
    assistant_declined: ["I can't help with that request.", "Mentumi mmoa wo wɔ saa adeɛ yi ho."],
    assistant_busy: ["The assistant is busy. Please try again in a moment.", "Ɔboafoɔ no anya adwuma. San hwɛ bio nkyɛ."],
    too_many_requests: ["Please wait a moment before asking again.", "Twɛn kakra ansa na woabisa bio."],
  };
  const pair = texts[error] ?? ["The assistant isn't available right now. You can still tap a phrase.", "Ɔboafoɔ no nni hɔ seesei. Wobɛtumi de wo nsa amia kasasin bi so."];
  return en ? pair[0] : pair[1];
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
