/**
 * UI text in English and Twi.
 *
 * ⚠️ The Twi strings are an unreviewed DRAFT. PRD §11 requires native speakers
 * to validate all terminology before any user sees it. Do not ship as-is.
 */

import { formatCedis, pesewas, type Pesewas } from "../../src/money.js";
import type { AssistantMessage, RequestSummary } from "./voice/session";
import type { SmallTalkTopic } from "./voice/smalltalk";
import { forNetwork, networkName, ussdCode } from "./voice/ussd";
import { describeSchedule } from "../../src/money-reminders.js";
import { TW_REVIEW } from "./review/tw-review";
import { applyReview } from "./review/twi";
import { inNativeApp } from "./native/bridge";

export type Language = "en" | "tw";

/** First letter in capitals, for a period word that starts a sentence. */
const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const en = {
  greeting: { morning: "Good morning", afternoon: "Good afternoon", evening: "Good evening" },
  totalBalance: "Total accessible balance",
  partialTotal: "Partial total: some accounts could not be reached",
  notSharedTotal: "Not included: the provider doesn't share this balance",
  balanceNotShared: "Balance not shared",
  screenLoad: {
    loading: "Opening…",
    offline: "This screen needs a connection the first time it's opened. Check your data or Wi-Fi and try again.",
    retry: "Try again",
    back: "Back to Home",
  },
  hideBalance: "Hide balances",
  showBalance: "Show balances",
  notifications: "Notifications",
  unread: "unread",
  scan: {
    open: "Scan a code to pay",
    title: "Scan to pay",
    demo: "Demo: only the made-up demo merchants below can be paid. Real GhQR merchants need the payment partner (not chosen yet).",
    camera: "Use the camera",
    cameraStop: "Stop the camera",
    cameraHint: "Point the camera at the merchant's QR code.",
    photo: "Choose a photo of a code",
    photoHint: "The photo is read on this phone and isn't kept or sent.",
    noReader: "This browser can't read QR codes from the camera or a photo. Try Chrome on Android, or paste the code's text below.",
    noCamera: "The camera couldn't start. Check the browser's camera permission, or choose a photo instead.",
    notFound: "No QR code found in that photo. Try again closer and in good light.",
    paste: "Or paste the code's text",
    read: "Read the code",
    samples: "Demo codes to try",
    sample: {
      static: "Esi's Provisions (you type the amount)",
      dynamic: "Kofi's Chop Bar (GH₵45.50, bill INV-2041)",
      mismatch: "A code with a different name on it",
      unknown: "A merchant we don't support",
      damaged: "A damaged code",
    },
    tabs: { qr: "QR code", bill: "Bill or invoice" },
    bill: {
      intro: "Use a bill you got on paper, by SMS or by email. You check every detail before anything is paid.",
      photo: "Choose a photo of the bill",
      photoQr: "Found a QR code on the bill: read it below.",
      photoNote: "We can't read the writing in photos yet (no reading service is chosen). Keep the photo open and type the details below. It stays on this phone and isn't sent.",
      paste: "Or paste the bill's text (from an SMS or email)",
      find: "Find the details",
      samples: "Demo bills to try",
      sample: {
        ecg: "ECG postpaid SMS",
        water: "Ghana Water email",
        invoice: "Shop invoice",
        partial: "A bill with the amount missing",
        scam: "A suspicious \"final notice\"",
      },
      details: "Check the details",
      found: "Found in the bill: check it",
      missing: "Missing: please fill in",
      biller: "Biller",
      chooseBiller: "Choose the biller",
      reference: "Account, meter or invoice number",
      amount: "Amount (GH₵)",
      notes: {
        several_amounts: "The bill shows more than one amount. Type the one you want to pay.",
        reference_invalid: "The number on the bill doesn't look right for this biller. Check it and type it again.",
        asks_to_send_to_phone: "This text asks you to send money to a phone number. Real bills are paid to the biller, never to a person's number. This could be a scam. We'll only pay the biller you choose.",
      },
      nothing: "We couldn't find any bill details in that text. Choose the biller and type them.",
      continue: "Continue to pay",
      next: "Next the biller checks the number. You choose the account, check the fee and confirm, then approve on your provider's own prompt.",
    },
    result: "What the code says",
    pays: "Pays",
    verified: "Registered merchant",
    nameOnCode: "Name on the code",
    city: "Town",
    amount: "Amount",
    amountMissing: "Not in the code: you'll type it",
    reference: "Reference",
    none: "None",
    unsupported: "We can't pay this merchant yet: they aren't in our merchant list, so we can't check who the money would go to. Nothing was paid.",
    errors: {
      not_a_payment_code: "This isn't a merchant payment code.",
      damaged: "This code is damaged or has been changed. Ask the merchant for another one.",
      not_cedis: "This code isn't in Ghana cedis.",
      not_ghana: "This code is for a merchant outside Ghana.",
      bad_amount: "The amount in this code can't be read.",
    },
    continue: "Continue to pay",
    next: "Next you choose the account, check the fee and confirm. Then approve on your provider's own prompt.",
  },
  safety: {
    title: "Safety and scams",
    open: "Safety and scams",
    openHint: "Pause sending, report a scam, safety tips",
    demoNote: "In-browser demo: pauses and reports stay in this tab and are sent nowhere.",
    status: {
      active: "Sending money is on",
      activeHint: "If your phone is lost or someone else may be using your account, pause sending. Money can still come in.",
      self: (until: string | null) => (until ? `You paused sending money until ${until}` : "You paused sending money until you turn it back on"),
      automatic: (until: string | null) => `Sending is paused${until ? ` until ${until}` : ""} for your safety`,
      automaticHint: "Several payments were declined on the provider's prompt. If that wasn't you, report it below and sign out phones you don't know in Profile. This pause ends on its own; it can't be turned off early here.",
      pausedHint: "Payments, bills and cash withdrawals are stopped. Money coming in, balances and history still work, and so do rules between your own accounts.",
    },
    pause: "Pause sending money",
    durations: { "1h": "For 1 hour", "24h": "For 24 hours", until_resumed: "Until I turn it back on" },
    resume: "Turn sending back on",
    reportTitle: "Report a scam or misuse",
    reportHint: "Your report goes to an authorised review team. It isn't proof of anything, and the other person isn't told.",
    reasons: {
      scam_warning: "A payment that looked like a scam",
      pressured: "Someone pressured or tricked me into paying",
      unknown_person: "I don't recognise a payment or the person",
      account_misuse: "Someone else may be using my account",
      other: "Something else",
    },
    send: "Send report",
    sent: "Report sent. It will be reviewed.",
    misuseTip: "Also pause sending above, and sign out any phone you don't know in Profile → Your devices.",
    reportsTitle: "Your reports",
    reportStatus: { open: "Waiting for review", reviewed: "Reviewed" },
    tipsTitle: "Staying safe",
    tips: [
      "Nobody from your network, bank or this app will ask for your PIN, password or a code. Never say them aloud, even to the assistant.",
      "\"I sent money to you by mistake, send it back\": check your own balance or statement first. Scammers fake these messages.",
      "Real prizes and promotions never ask you to pay a fee first.",
      "Promises to double your money or guaranteed returns are scams.",
      "If someone is rushing or frightening you, stop. Call them back on a number you already know.",
      "Keep your phone locked. If it's lost, pause sending here and call your network to block the SIM.",
    ],
    notProof: "Warnings in this app come from simple checks. They aren't proof that anyone did anything wrong.",
    errors: {
      already_paused: "Sending is already paused.",
      automatic_pause: "This pause ends on its own. It can't be turned off early here.",
      failed: "That didn't work. Try again.",
    },
  },
  notices: {
    markAll: "Mark all read",
    serviceTitle: "Service notice",
    serviceSafe: "From the app team. Notices never ask for your PIN and never contain links or numbers to call.",
    empty: "Nothing yet. Payments, money arriving and your rules will show here.",
    demo: "Demo notifications, made on this device. With “Dev API server”, the server creates them when payments finish, money arrives or a rule acts.",
    deviceTitle: "Alerts on this device",
    deviceBody: "Show new notifications even when this tab isn't open. Your browser will ask first.",
    deviceHidden: "Balances are hidden, so alerts won't show amounts.",
    deviceDenied: "Your browser didn't allow alerts. You can change that in the browser's site settings.",
    pushBody: "Show new notifications on this phone, even when the app is closed. Your browser will ask first.",
    pushFailed: "Alerts work while the app is open, but this browser couldn't sign up for alerts when it's closed.",
    spokenTitle: "Read new alerts aloud",
    spokenBody: "While the app is open, new notifications are read aloud with this phone's voice. Turn it off in crowded places.",
    spokenHidden: "Amounts are never read aloud while your balances are hidden.",
    spokenNoVoice: "This phone has no voice for this language, so alerts are shown, not read.",
    spokenOn: "New alerts will be read aloud.",
  },
  demoMode: "Demo Mode",
  /** Real mode: everything shown is from real providers. */
  liveMode: "Live",
  /** Real mode: features that still need a partner. */
  notLiveYet: {
    back: "Back",
    title: "Not available yet",
    bills: "Paying bills, airtime and data needs a billing partner. It will come in a later update.",
    cash: "Cash deposits and withdrawals with agents need the agent network. They will come in a later update.",
    scan: "Paying a shop by scanning its code needs a payment partner. It will come in a later update.",
    agent: "Agent mode needs the mobile money networks' agent service. It will come in a later update.",
  },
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
  cancelled: "Cancelled",
  nav: { home: "Home", activity: "Activity", voice: "Voice", automation: "Automation", profile: "Profile", chat: "Chat", money: "Money" },
  voicePrompt: "What would you like to do today?",
  typeEntry: "Type a request instead",
  offline: {
    title: "Payments to send later",
    explain: "Write down a payment now, even with no connection. It stays on this phone. Nothing is sent until you're online and send it: then you see the registered name and the fee, confirm, and approve on your provider's prompt as usual.",
    needsConnection: "You're offline. The assistant, payments, bills and cash need a connection to your provider. You can prepare a payment here and send it later.",
    newTitle: "Prepare a payment",
    who: "Who to pay",
    anotherNumber: "Another phone number",
    phone: "Phone number",
    amount: "Amount (GH₵)",
    from: "Pay from",
    chooseLater: "Choose when sending",
    accountGone: "Account no longer connected: choose when sending",
    note: "Note (optional)",
    save: "Save to send later",
    saved: "Saved on this phone. Nothing has been sent.",
    nothingSent: "Saving doesn't send money or contact your provider.",
    listTitle: (n: number) => (n === 1 ? "1 payment waiting" : `${n} payments waiting`),
    empty: "Nothing waiting.",
    notSent: "Not sent yet",
    fromLine: (account: string) => `From: ${account}`,
    review: "Review and send",
    waitForConnection: "Needs a connection",
    remove: "Delete this draft",
    offlineBanner: "You're offline. Nothing can be sent until you're back online.",
    prepare: "Prepare",
    backOnline: (n: number) => (n === 1 ? "You're online. 1 payment is waiting to be sent." : `You're online. ${n} payments are waiting to be sent.`),
    reviewShort: "Review",
    homeRow: (n: number) => (n === 1 ? "1 payment to send later" : `${n} payments to send later`),
    errors: {
      phone_invalid: "Enter a Ghana phone number, like 055 123 4567.",
      amount_invalid: "Enter an amount in cedis, like 20 or 45.50.",
      note_too_long: "Keep the note to 140 characters.",
      too_many: "You have 20 payments waiting. Send or delete some first.",
    },
  },
  simple: {
    speak: "Talk to the assistant",
    speakHint: "Say what you want: send money, check a balance, pay a bill",
    bills: "Pay a bill or buy airtime",
    billsHint: "Electricity, water, TV, airtime and data",
    cash: "Cash with an agent",
    cashHint: "Withdraw or deposit cash",
    switchBack: "Simplified mode is on. Change it in Profile.",
  },
  profile: {
    title: "Profile",
    demo: "Demo profile: kept on this device only",
    signedInAs: "Signed in as",
    notSignedIn: "Not signed up on this device",
    mode: { individual: "Personal", business: "Business", agent: "Agent" },
    sections: { preferences: "Preferences", accessibility: "Easier to use", accounts: "Accounts", voice: "Voice", privacy: "Privacy and security", modeTitle: "Mode" },
    language: "Language",
    theme: "Appearance",
    light: "Light",
    dark: "Dark",
    manageAccounts: "Manage accounts",
    defaultAccount: "Default account",
    noDefault: "None: I'll ask each time",
    voiceConsent: "Use the microphone",
    voiceConsentOn: "On: what you say becomes text in your browser; recordings are not kept",
    voiceConsentOff: "Off: you'll be asked before the microphone is used",
    spokenReplies: "Read replies aloud",
    tapSounds: "Tap sounds",
    talkOver: "Talk over the assistant",
    talkOverHelp: "In a spoken conversation, just start talking to interrupt: the voice stops and it listens. Turn off if your phone hears its own voice.",
    nameLabel: "What the assistant calls you",
    namePlaceholder: "Your first name",
    nameSave: "Save",
    nameSaved: "Saved.",
    nameInvalid: "Please use letters only (up to 40).",
    tapSoundsHelp: "A soft click and a light buzz when you tap a button. In the Android app it follows your phone's touch sound and vibration settings.",
    spokenRepliesHelp: "With natural Ghanaian voices when the server has them on (Abena AI for English and Twi, Khaya AI for Twi), otherwise this phone's own voice. Balances are never read aloud while hidden.",
    contacts: "Match names to my contacts",
    contactsHelp: "Off: only phone numbers and your saved recipients work. Contact names are never sent to the AI.",
    recipients: "Saved and recent recipients",
    recipientsHelp: "Nicknames like “Mummy”, favourites, people you paid recently",
    hideBalances: "Hide balances",
    textSize: "Text size",
    textSizes: { standard: "Standard", large: "Large", larger: "Larger" },
    textSizeHelp: "Makes words and buttons bigger across the app.",
    simpleMode: "Simplified mode",
    simpleModeHelp: "Fewer things on Home and bigger buttons. Everything else still works, and you can switch back here.",
    lowData: "Save data",
    lowDataHelp: "Uses less mobile data: your phone's own font, notifications checked every 5 minutes, and balances and history reused for a few minutes. Payments are always checked fresh.",
    pinNote: "This app never asks for your PIN, password or one-time code. You approve payments on your provider's own prompt.",
    pilotFree: "Free during the pilot. We will tell you before anything costs money. Your provider's own fees still apply.",
    privacySummary: "What we keep: your settings and the payments you make here (5 years, as the law requires). Alerts are deleted after 12 months. Full numbers stay with your provider.",
    switchToAgent: "Switch to agent mode",
    switchToPersonal: "Switch to personal mode",
    switchToBusiness: "Switch to business mode",
    devices: "Your devices",
    thisDevice: "This device",
    lastSeen: (when: string) => `Last used ${when}`,
    signOutDevice: "Sign out",
    devicesLocal: "Devices are listed when you sign in on the dev API server.",
    signOut: "Sign out",
    signOutHelp: "You'll go back to the welcome screen. Your settings on this device are kept.",
    about: {
      title: "About",
      madeBy: "Made in Ghana by IntegraFlow Systems Group.",
      official: "The real app only comes from our download page. We never ask for your PIN.",
      contact: "Contact us on Snapchat: @integraflow",
      friendTitle: "From our team: HerSpace",
      friend: "HerSpace raises awareness of cervical cancer and helps women get consultation. Its founder, part of our team, inspired this app. Thank you.",
      friendVisit: "Visit HerSpace",
    },
    deleteData: "Delete my data on this device",
    deleteConfirm: "Delete your profile, consents and account names from this device? This can't be undone. (Payments already made stay with your provider.)",
    deleteYes: "Yes, delete",
    closeAccount: "Close my account",
    closeAccountHelp: "Ends your account with us. Your mobile money and bank accounts stay open with your provider.",
    closeTitle: "Close your account?",
    closePoints: [
      "You'll be signed out on every phone, and automatic transfers stop.",
      "Your linked accounts are disconnected. Your money stays with your provider.",
      "Alerts, saved bills and reminders are deleted now.",
      "Payment and identity records are kept for 5 years, as the law requires, then deleted.",
      "This can't be undone. Signing in again with your number starts a new, empty account.",
    ],
    closeUnderstand: "I understand this can't be undone",
    closeYes: "Close my account",
    closeBusy: "Closing…",
    closeInProgress: "A payment is still in progress. Wait until it has finished, then try again.",
    closeFailed: "We couldn't close your account. Check your connection and try again.",
    cancel: "Cancel",
    on: "On",
    off: "Off",
  },
  bills: {
    title: "Pay bills",
    demo: "Demo only: meter numbers, customers and amounts are made up, and nothing is really paid. Real billers come through the payment partner (not chosen yet).",
    saved: "Saved",
    all: "All billers",
    categories: { electricity: "Electricity", water: "Water", tv: "TV", internet: "Internet", airtime: "Airtime", data: "Data", merchant: "Shops" },
    qr: {
      fromCode: "From the merchant's code. The merchant and reference can't be changed here; to pay someone else, go back and scan their code.",
      nameDiffers: (code: string, registered: string) => `The code says "${code}", but it pays "${registered}". Pay only if that is the shop in front of you. Swapped QR stickers are a known scam.`,
      amountFixed: "Set by the merchant's code. If it's wrong, ask the merchant for a new code.",
    },
    remove: (name: string) => `Remove ${name}`,
    reminder: {
      set: (name: string) => `Reminder for ${name}`,
      title: "Bill reminder",
      intro: "I'll put a reminder in Notifications before this bill is due each month. It only reminds you: paying still needs your confirmation and your provider's approval.",
      dueDay: "Due on day (each month)",
      before: "Remind me",
      beforeOption: (n: number) => (n === 0 ? "On the day" : n === 1 ? "1 day before" : `${n} days before`),
      save: "Save reminder",
      off: "Turn off",
      cancel: "Cancel",
      summary: (day: number, before: number, next: string) =>
        `Reminder: ${before === 0 ? "on" : `${before} day${before === 1 ? "" : "s"} before`} day ${day} · next due ${next}`,
    },
    referenceLabel: (label: string) => `Enter the ${label}`,
    tryDemo: (ref: string) => `Use demo number ${ref}`,
    check: "Check",
    onRecord: "Name on record",
    due: "Amount due",
    payDue: "Pay amount due",
    amount: "Amount (GH₵)",
    limits: (min: string, max: string) => `From ${min} to ${max}`,
    bundle: "Choose a bundle",
    bundleRow: "Bundle",
    fromRequest: "These fit what you asked for.",
    showAll: "Show all billers",
    from: "Pay from",
    findCheapest: "Find the cheapest account",
    cheapestAsked: "You asked for the account with the lowest fee: I'll compare them before you continue.",
    cheapestPicked: "The cheapest account that can pay is selected. You can pick another.",
    compareFirst: "Enter the amount first, then compare.",
    continue: "Continue",
    confirmTitle: "Check before you pay",
    biller: "Biller",
    reference: "Reference",
    customer: "Customer",
    fee: "Fee",
    total: "Total",
    confirm: "Confirm and pay",
    change: "Go back and change",
    approveTitle: "Approve on your provider's prompt",
    approveHelp: "Your provider will ask you to approve this payment. This app never asks for your PIN.",
    approved: "I've approved it",
    demoControls: "Demo only: stands in for the provider's prompt",
    simulateApprove: "Approve on provider prompt",
    simulateDecline: "Decline",
    doneTitle: "Payment result",
    token: "Your electricity token",
    tokenDemo: "DEMO token: not a real token. A real one comes from the biller.",
    saveBiller: "Save this biller",
    savedNow: "Saved. It will show at the top next time.",
    payAnother: "Pay another bill",
    backHome: "Back to Home",
  },
  recipients: {
    title: "Recipients",
    intro: "People you pay. Kept on this phone only, and checked with the provider every time you pay.",
    saved: "Saved and favourites",
    noneSaved: "No saved recipients yet. Save someone after paying them, or add a number below.",
    banks: "Bank accounts",
    noBanks: "No saved bank accounts. After a payment to a bank account succeeds, you can save it here with a nickname, such as “Rent”.",
    recent: "Recently paid",
    clearRecent: "Clear recently paid",
    save: "Save",
    saveNamed: (name: string) => `Save ${name}`,
    rename: "Rename",
    remove: "Remove",
    keep: "Keep",
    removeConfirm: (name: string) => `Remove ${name}?`,
    removed: (name: string) => `${name} removed.`,
    renamed: "Saved.",
    added: (name: string) => `${name} saved.`,
    favourite: (name: string) => `Make ${name} a favourite`,
    unfavourite: (name: string) => `Remove ${name} from favourites`,
    add: "Add by number",
    number: "Mobile number",
    numberHelp: "We'll ask the provider for the registered name first.",
    tryDemo: (n: string) => `Use demo number ${n}`,
    check: "Check number",
    badNumber: "That doesn't look like a Ghana mobile number.",
    notFound: "The provider has no registered name for that number.",
    registered: (name: string, masked: string, network: string) => `Registered to ${name} · ${masked} · ${network}`,
    nickname: "Nickname (optional)",
    nicknameHint: "e.g. Mummy, Landlord",
    markFavourite: "Favourite",
    saveRecipient: "Save recipient",
    errors: { nickname_taken: "Another recipient already has that nickname.", already_saved: "That number is already saved.", nickname_too_long: "Use a shorter nickname (30 characters at most)." },
    offer: (name: string) => `Save ${name} for next time?`,
    offerSaved: (name: string) => `${name} saved. Next time just say their name or nickname.`,
    mismatch: (expected: string, registered: string) => `The provider says this number is registered to ${registered}, not ${expected}. Only confirm if that's right.`,
  },
  activity: {
    title: "Activity",
    demo: "Sample activity for the demo. Switch \"Data comes from\" to the dev API server to see real payments.",
    live: "Payments made in this app",
    empty: "No payments yet. Payments you make with the assistant will show here.",
    checking: "Checking payments that were still in progress…",
    filters: { all: "All", pending: "In progress", failed: "Not completed" },
    recovery: (finished: number, waiting: number, unreachable: number) =>
      [
        finished > 0 ? `${finished === 1 ? "1 payment" : `${finished} payments`} finished while the app was closed.` : "",
        waiting > 0 ? `${waiting === 1 ? "1 payment is" : `${waiting} payments are`} still waiting for the network. Nothing was sent again.` : "",
        unreachable > 0 ? `Couldn't reach the provider for ${unreachable === 1 ? "1 payment" : `${unreachable} payments`}. Try again later.` : "",
      ]
        .filter(Boolean)
        .join(" "),
    detailTitle: "Payment details",
    amount: "Amount",
    fee: "Fee",
    total: "Total",
    to: "To",
    network: "Network",
    number: "Mobile number",
    bank: "Bank",
    accountNumber: "Account number",
    from: "From",
    reference: "Provider reference",
    started: "Started",
    status: "Status",
    timeline: "What happened",
    checkStatus: "Check status with provider",
    stillWaiting: "Still waiting for the network. Nothing will be sent again; we'll keep checking when you open the app.",
    unknownHelp: "The provider hasn't told us the result yet. Don't send it again: if the first one went through, you'd pay twice.",
    rule: "Rule",
    approve: {
      title: "Waiting for you",
      body: "Your rule prepared this transfer. Nothing moves until you confirm it here and approve it on your provider's own prompt.",
      confirm: "Confirm and get the prompt",
      prompt: "Get the prompt again",
      phoneTitle: "On your phone",
      approved: "I've approved it",
      notYet: "Not approved on your phone yet. Approve the prompt, then tap again.",
      cancel: "Don't move it",
      requoted: "The fee was checked again because some time passed. Check the amount and fee, then confirm again.",
      pin: "This app never asks for your PIN. Enter it only on your provider's own prompt.",
    },
    notFound: "This payment can't be found.",
  },
  accounts: {
    title: "Your accounts",
    manage: "Manage",
    back: "Back",
    demo: "Demo accounts: approval happens on a simulated provider prompt",
    noneYetLive: "No wallet linked yet. Link your MoMo wallet for free on the Money tab; send money from the chat with your MoMo menu.",
    status: { connected: "Connected", expired: "Connection expired", revoked: "Disconnected" },
    defaultBadge: "Default",
    defaultHelp: "When you don't say which account, payments come from your default. With no default, I ask each time.",
    makeDefault: "Make default",
    rename: "Rename",
    renameLabel: (provider: string) => `Your name for this ${provider} account`,
    renamePlaceholder: "e.g. Chop money",
    clearName: "Use the provider's name",
    save: "Save",
    cancel: "Cancel",
    reconnect: "Reconnect",
    disconnect: "Disconnect",
    disconnectConfirm: (name: string) =>
      `Disconnect ${name}? You won't be able to pay from it or see its balance. Smart rules that use it will be paused. Past payments stay in your history.`,
    disconnectYes: "Yes, disconnect",
    expiredHelp: "Your provider's permission ended. Reconnect to use it again.",
    add: "Add an account",
    noneYet: "No accounts connected yet. Tap to add your Mobile Money or bank account.",
    addTitle: "Add an account",
    chooseProvider: "Provider",
    numberLabel: (kind: "mobile_money" | "bank"): string => (kind === "bank" ? "Bank account number" : "Mobile Money number"),
    numberHint: "Your provider will ask you to approve. We never ask for your PIN.",
    demoNumber: (number: string) => `Demo number: ${number}`,
    continue: "Continue",
    waitingTitle: "Approve on your provider's prompt",
    waitingBody: (provider: string, masked: string) => `${provider} is asking you to approve linking ${masked}. Approve it in the ${provider} app or USSD prompt, then come back.`,
    approvedTitle: "Approved",
    approvedBody: (provider: string) => `${provider} confirmed this account is yours.`,
    checkedTitle: "Number found",
    checkedBody: (provider: string) =>
      `${provider} has an active account for this number. It will ask this phone to approve every payment, so only the owner can pay from it.`,
    nicknameOptional: "Give it your own name (optional)",
    finish: "Connect account",
    checkAgain: "I've approved it",
    declinedTitle: "Not approved",
    declinedBody: "The provider says it wasn't approved. Nothing was connected.",
    close: "Close",
    notice: {
      added: (name: string) => `${name} is connected.`,
      reconnected: (name: string) => `${name} is connected again.`,
      disconnected: (name: string, rules: number) => `${name} is disconnected.${rules > 0 ? ` ${rules === 1 ? "1 smart rule was" : `${rules} smart rules were`} paused.` : ""}`,
      renamed: (name: string) => `Saved. It's now called ${name}.`,
      default: (name: string) => `Payments now come from ${name} unless you say otherwise.`,
    },
  },
  onboarding: {
    demo: "Demo sign-up: no real SMS, no real accounts",
    step: (n: number, of: number) => `Step ${n} of ${of}`,
    back: "Back",
    next: "Continue",
    welcomeTitle: "Your financial assistant",
    welcomeBody: "Send money, check balances and set up smart rules across your Mobile Money and bank accounts, by voice or text, in English or Twi.",
    welcomeBodyLive: "Send money and keep track of your Mobile Money, by voice or text, in English or Twi.",
    welcomePoints: [
      "You always confirm before money moves.",
      "Your PIN stays with your provider. We never ask for it.",
      "Your money stays with your bank or wallet.",
    ],
    start: "Get started",
    readToMe: "Read this to me",
    readToMeHelp: "Each step is read aloud. Your sign-in code is never read aloud.",
    listen: "Listen",
    stopListening: "Stop",
    cantSpeak: "This phone has no voice for this language, so the steps can't be read aloud. A family member or agent can help.",
    lookTitle: "How should the app look?",
    looks: {
      simple: ["Simple", "Only big buttons: talk, pay a bill, get cash."],
      full: ["Full", "Everything on the home screen."],
    } as Record<"simple" | "full", [string, string]>,
    lookLater: "You can change this later in Profile.",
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
    codeShown: (code: string) => `Text messages aren't connected yet, so your code is shown here: ${code}.`,
    codeShownBody: "Enter the 6-digit code below.",
    notInvited: "This number isn't on the invite list yet. Ask the team to add it.",
    smsFailed: "We couldn't send the code just now. Please try again in a minute.",
    codeNote: "This code only signs you in to this app. It is never your Mobile Money PIN or a bank code.",
    codeLabel: "6-digit code",
    codeWrong: "That code isn't right. Please check and try again.",
    codeExpired: "That code has expired. Send a new one.",
    codeLocked: "Too many tries. Send a new code.",
    resend: "Send a new code",
    verify: "Verify",
    modeTitle: "How will you use the app?",
    nameTitle: "What should I call you?",
    nameHelp: "Your first name or a nickname, so I can greet you. Optional, and you can change it in Profile.",
    namePlaceholder: "e.g. Ama",
    nameInvalid: "Please use letters only (up to 40).",
    modes: {
      individual: ["Personal", "Send, receive and manage your own money."],
      agent: ["Mobile Money agent", "Cash-in, cash-out, float and reconciliation."],
      business: ["Business", "Record sales and expenses, and see what came in and went out."],
    } as Record<"individual" | "agent" | "business", [string, string]>,
    privacyTitle: "Privacy and terms",
    privacyPoints: [
      "We only use your data to provide the service.",
      "Sign-in codes are deleted after a day, signed-out devices after 90 days, and alerts after 12 months. Payment and identity records are kept for 5 years, as the law requires.",
      "Voice recordings are not kept. Only the text of your request is used.",
      "During the pilot we count which parts of the app you open, to learn what is useful. Only counts: no amounts, names or words. Counts are deleted after 12 months.",
      "Your contact list is never uploaded. Names are matched on your phone.",
      "Payments are approved on your provider's own screen, never in this app.",
    ],
    privacyDraft: "The full privacy policy and terms still need to be written with legal advice. This is a summary for the demo.",
    privacyDraftLive: "This is a short summary. The full privacy policy and terms are being written with a lawyer before launch.",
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
    lookSimpleLive: ["Simple", "Only big buttons: talk and send money."] as [string, string],
    doneBodyLive: "Say or type what you need, like “Send 20 cedis to 024 123 4567”. I'll get it ready and open your MTN MoMo menu. Your PIN only goes into MTN's screen.",
    open: "Open the app",
    restart: "Restart onboarding",
  },
  language: "Language",
  loading: "Loading accounts…",
  balancesOffline: "You're offline, so balances can't be checked. They'll load when you're back online.",
  balancesFailed: "Balances couldn't be loaded right now. Try again in a moment.",
  lowData: {
    reused: "Saving data: shown from a few minutes ago.",
    refresh: "Check now",
    refreshBalances: "Refresh balances",
  },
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
    ask: {
      label: "Ask or give a command",
      placeholder: "e.g. How much MTN float do I have?",
      send: "Send command",
      listen: "Speak a command",
      listening: "Listening…",
      examples: ["How much MTN float do I have?", "How much have I earned today?", "Deposit 500 cedis into 024 412 3456", "Alert me when my Telecel float reaches 500 cedis"],
      textOnly: "Discreet mode: answers are shown, never spoken.",
      float: (network: string, amount: string) => `Your ${network} float is ${amount}.`,
      floatAll: (lines: string, total: string) => `Float: ${lines}. Total ${total}.`,
      earnings: (amount: string, count: number) =>
        count === 0 ? "No confirmed transactions today yet, so no commission yet." : `Today you've earned ${amount} in commission from ${count} confirmed transaction${count === 1 ? "" : "s"}.`,
      reconcile: "Count the cash in your drawer and enter it. I'll compare it with your records and what the networks report.",
      deposit: "deposit",
      withdrawal: "withdrawal",
      cashReady: (what: string, amount: string | null, who: string | null, network: string | null, guessed: boolean) =>
        `I've filled in a ${what}${amount ? ` of ${amount}` : ""}${who ? ` for ${who}` : ""}${network ? ` on ${network}` : ""}.${guessed ? " The network is a guess from the number: check with the customer." : ""} Check the details and record it; it stays pending until the network confirms.`,
      alertMissing: "Say the network and the amount, for example “Alert me when my Telecel float reaches 500 cedis”.",
      alertSet: (network: string, amount: string) => `Done. I'll warn you when your ${network} float is at or below ${amount}.`,
      failed: "That didn't work. Please try again.",
      help: "I can tell you your float or today's commission, start a deposit or withdrawal, reconcile today, or set a float alert. Try one of the examples.",
    },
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
      networkGuessed: "Guessed from the number. Numbers can move networks, so check with the customer.",
      fromCommand: "Filled in from your command. Check every detail before you record it.",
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
  insights: {
    title: "Insights",
    homeTitle: "Where your money went",
    homeBody: "Spending by category, regular payments and anything unusual, from your own records.",
    back: "Back",
    periodsLabel: "Period",
    periods: { week: "This week", month: "This month", last_month: "Last month" },
    moneyIn: "Money in",
    moneyOut: "Money out",
    fees: "Fees paid",
    moved: "Moved between your accounts",
    movedNote: "Not counted as spending.",
    count: (n: number) => (n === 1 ? "1 payment" : `${n} payments`),
    vsBefore: (text: string) => `${text} on the period before`,
    up: (amount: string) => `Up ${amount}`,
    down: (amount: string) => `Down ${amount}`,
    same: "Same",
    spendingTitle: "Spending by category",
    spendingEmpty: "No spending recorded in this period.",
    incomeTitle: "Money in by category",
    peopleTitle: "Paid most to",
    recurringTitle: "Regular payments",
    recurringLine: (amount: string, day: number, months: number) => `About ${amount} around day ${day} of the month · seen in ${months} months`,
    unusualTitle: "Unusual for you",
    unusualNote: "Compared with your own records. Worth a look; it doesn't mean anything is wrong.",
    largePayment: (who: string, amount: string, typical: string) => `${who}: ${amount}. You usually pay about ${typical} for this kind of thing.`,
    categoryUp: (category: string, amount: string, previous: string) => `${category}: ${amount}, up from ${previous} in the period before.`,
    someone: "A payment",
    gapsTitle: "What these numbers may be missing",
    gaps: {
      no_records: "Nothing recorded in this period.",
      pending: (n: number, amount: string) => (n === 1 ? `1 payment of ${amount} is still in progress and isn't counted yet.` : `${n} payments (${amount}) are still in progress and aren't counted yet.`),
      failed: (n: number) => (n === 1 ? "1 failed payment is left out." : `${n} failed payments are left out.`),
      starts_after: (day: string) => `Your records start on ${day}, so this period isn't complete.`,
      no_previous: "There's nothing from the period before to compare with.",
      demo: "Includes DEMO history, not real payments.",
    },
    scope: "Only payments made with this app, and money your linked accounts reported receiving. Cash spent and other accounts aren't seen.",
    paymentsTitle: "Payments in this period",
    changeCategory: (who: string) => `Change category for ${who}`,
    categoryLabel: "Category",
    corrected: "You changed this",
    undo: "Use the suggested category",
    pending: "In progress",
    failed: "Failed",
    demo: "DEMO",
    close: "Close",
    save: "Save",
    ask: {
      label: "Ask about your money",
      placeholder: "e.g. How much did I send to my mother last month?",
      send: "Ask",
      listen: "Speak your question",
      listening: "Listening…",
      examples: ["How much did I send to my mother last month?", "How much did I spend on transport this month?", "Anything unusual?", "How am I doing this month?"],
      periods: { week: "this week", month: "this month so far", last_month: "last month" },
      help: "I can tell you how much you sent to someone, spent on something, received or paid in fees, what's unusual, your regular payments, or a summary. Try one of the examples.",
      failed: "I couldn't work that out just now. Please try again.",
      paidTo: (names: string, when: string, amount: string, count: number) => `${cap(when)} you sent ${names} ${amount}${count === 1 ? "" : ` in ${count} payments`}.`,
      paidToNone: (who: string, when: string) => `I found no completed payments to “${who}” ${when}. I can only see payments made with this app and on your linked accounts.`,
      pendingTo: (count: number, amount: string) => (count === 1 ? `Another payment of ${amount} is still in progress.` : `${count} more payments (${amount}) are still in progress.`),
      spent: (when: string, amount: string, count: number, on: string | null) =>
        count === 0
          ? `${cap(when)} you haven't spent anything${on ? ` on ${on}` : ""} through this app yet. I can only see payments made with this app and on your linked accounts.`
          : `${cap(when)} you spent ${amount}${on ? ` on ${on}` : ""}${count === 1 ? ", in 1 payment." : `, in ${count} payments.`}${on ? "" : " Money moved between your own accounts isn't counted."}`,
      received: (when: string, amount: string, count: number) => `${cap(when)} ${amount} came in${count === 1 ? ", in 1 payment." : `, in ${count} payments.`}`,
      receivedScope: "That's money your linked accounts reported receiving; cash in hand isn't seen.",
      fees: (when: string, amount: string) => `${cap(when)} you paid ${amount} in fees.`,
      unusualNone: (when: string) => `Nothing looks unusual ${when}, compared with your own records.`,
      unusualSome: (count: number, when: string) => `${count === 1 ? "One thing looks" : `${count} things look`} unusual ${when}, compared with your own records:`,
      recurringNone: "I haven't found regular payments yet. I need about three months of payments to the same person.",
      recurring: (lines: string) => `Your regular payments: ${lines}.`,
      recurringLine: (name: string, amount: string) => `${name}, about ${amount} a month`,
      summary: (when: string, moneyIn: string, moneyOut: string, fees: string) => `${cap(when)}: ${moneyIn} came in and ${moneyOut} went out, with ${fees} in fees.`,
      topCategory: (category: string, amount: string) => `Most went on ${category.toLowerCase()}: ${amount}.`,
      comparedOut: (amount: string) => `In the period before, ${amount} went out.`,
      unusualCount: (count: number) => (count === 1 ? "One thing looks unusual; see below." : `${count} things look unusual; see below.`),
      statement: (when: string) => `Here's your statement for ${when}. It's downloading as a spreadsheet file.`,
    },
    readAloud: "Read the summary aloud",
    notSpokenTwi: "Answers are shown in Twi but not spoken: the Twi voice isn't switched on for this server.",
    hiddenNotSpoken: "Balances are hidden, so answers are shown, not spoken.",
    download: "Download statement (CSV)",
    downloadHint: "Every payment in this period, with its category, fee and status, for a spreadsheet. It stays on your phone.",
    statement: {
      headers: ["Date", "In or out", "Amount (GHS)", "Fee (GHS)", "Category", "Paid to / from", "Account", "Status", "Note"] as [string, string, string, string, string, string, string, string, string],
      direction: { in: "In", out: "Out" },
      status: { done: "Completed", pending: "In progress (not counted)", failed: "Failed (not counted)" },
      demo: "DEMO",
    },
    categories: {
      people: "Sent to people",
      food: "Food",
      transport: "Transport",
      housing: "Rent and housing",
      education: "School fees",
      utilities: "Bills (light, water, TV, internet)",
      airtime_data: "Airtime and data",
      health: "Health",
      giving: "Church and giving",
      shopping: "Shopping",
      business: "Business",
      cash: "Cash with an agent",
      savings: "Between your accounts",
      income: "Money received",
      other: "Other",
    },
  },
  business: {
    mode: "Business mode",
    switchToPersonal: "Personal",
    setupTitle: "Set up your business",
    setupBody: "Keep your sales and expenses apart from your personal money. Only you can see these records. Staff you add see only what they record.",
    nameLabel: "Business name",
    tradeLabel: "Kind of business (optional)",
    tradeHint: "For example: provisions shop, tailoring, chop bar",
    save: "Save",
    edit: "Edit business name",
    demoLocal: "DEMO records on this device only. With “Dev API server”, records are kept on the server.",
    demoServer: "Kept on the dev server. The demo shop's records are DEMO data.",
    periodsLabel: "Period",
    periods: { today: "Today", week: "This week", month: "This month" },
    sales: "Sales",
    expenses: "Expenses",
    net: "Money in minus money out",
    netNote: "From what you recorded. This is not profit.",
    count: (n: number) => (n === 1 ? "1 record" : `${n} records`),
    gaps: {
      no_records: "Nothing recorded in this period yet.",
      no_sales: "No sales recorded in this period.",
      no_expenses: "No expenses recorded, so this can't show profit. Add what you spent on stock, transport, rent and so on.",
      days: (n: number) => (n === 1 ? "1 day with nothing recorded. If you were open that day, records may be missing." : `${n} days with nothing recorded. If you were open on those days, records may be missing.`),
      cancelled: (n: number) => (n === 1 ? "1 cancelled record is left out." : `${n} cancelled records are left out.`),
    },
    recordSale: "Record a sale",
    recordExpense: "Record an expense",
    saleHint: "Money that came in",
    expenseHint: "Money that went out",
    spentOn: "What you spent on",
    soldBy: "Sales by kind",
    methodsTitle: "Cash, mobile money and bank",
    methodLine: (inText: string, outText: string) => `in ${inText} · out ${outText}`,
    methods: { cash: "Cash", momo: "Mobile money", bank: "Bank" },
    records: "Records",
    noRecords: "No records in this period.",
    kind: { sale: "Sale", expense: "Expense" },
    categories: {
      goods: "Goods",
      services: "Services",
      other: "Other",
      stock: "Stock",
      transport: "Transport",
      rent: "Rent",
      utilities: "Light and water",
      wages: "Wages",
      airtime_data: "Airtime and data",
      fees: "Fees",
    },
    cancelled: "Cancelled",
    cancelledBecause: (reason: string) => `Cancelled: ${reason}`,
    cancel: "Cancel",
    cancelTitle: "Cancel this record?",
    reasonLabel: "Why is it wrong?",
    reasonHint: "Records are never deleted. It stays in your history, marked cancelled, and is left out of totals.",
    confirmCancel: "Cancel record",
    keep: "Keep it",
    recordedBy: (name: string) => `Recorded by ${name}`,
    staff: {
      open: "Staff",
      title: "Staff",
      intro: "Add the people who help you. They sign in on their own phone with their own number and a one-time code. Never share your own phone, PIN or code.",
      roles: { clerk: "Sales clerk" },
      roleHelp: { clerk: "Can record sales and expenses and see only what they recorded. Can't see totals, reports, invoices, customers, balances or exports, and can't cancel records." },
      none: "No staff yet.",
      current: "Current staff",
      removed: "Removed",
      removedOn: (day: string) => `Removed ${day}`,
      addedOn: (day: string) => `Added ${day}`,
      add: "Add staff",
      nameLabel: "Name",
      phoneLabel: "Their phone number",
      phoneHint: "The number they'll sign in with, like 024 123 4567",
      roleLabel: "Role",
      save: "Add",
      remove: (name: string) => `Remove ${name}`,
      removeTitle: (name: string) => `Remove ${name}?`,
      removeBody: "They lose access straight away. Records they made stay in your history, marked with their name.",
      confirmRemove: "Remove",
      keep: "Keep",
      close: "Close",
      localNote: "On this device only, so nobody else can sign in to it. With “Dev API server”, staff sign in with their own number.",
    },
    clerk: {
      signedInAs: (name: string, role: string) => `Recording as ${name} · ${role}`,
      intro: "Record each sale and expense as it happens. The owner sees everything you record.",
      yours: "Your records",
      none: "You haven't recorded anything yet.",
      fixHint: "Made a mistake? Ask the owner to cancel the record. Records are never deleted.",
    },
    accounts: {
      title: "Business accounts",
      none: "No accounts are marked for business yet. Choose the wallet or bank account your sales go into, to keep business money apart from personal money.",
      choose: "Choose business accounts",
      done: "Done",
      useFor: (name: string) => `Use ${name} for business`,
      total: "Business money in these accounts",
      unavailable: "Balance unavailable",
      partial: "Some balances couldn't be read, so this total is incomplete.",
      sweep: "Sweep sales to the bank",
      sweepHint: "Opens an automatic rule to fill in: how much to keep in your wallet and the most to move each day. Nothing moves until you turn it on and approve on your provider's prompt.",
      sweepNeeds: "To sweep sales, mark a mobile money wallet for business and connect a bank account.",
      tag: "Business",
    },
    ask: {
      label: "Ask about your business",
      placeholder: "e.g. How much did I sell this week?",
      send: "Ask",
      listen: "Speak a question",
      listening: "Listening…",
      examples: ["How much did I sell this week?", "How much did I spend on transport this month?", "Who owes me?", "Record an expense of 20 cedis for transport"],
      periods: { today: "today", week: "this week", month: "this month", last_month: "last month" },
      sales: (period: string, amount: string, count: number) =>
        count === 0 ? `No sales recorded ${period}.` : `${cap(period)} you recorded ${amount} in sales from ${count} record${count === 1 ? "" : "s"}.`,
      expenses: (period: string, amount: string, count: number, on: string | null) =>
        count === 0 ? `No expenses${on ? ` on ${on}` : ""} recorded ${period}.` : `${cap(period)} you recorded ${amount} spent${on ? ` on ${on}` : ""}, from ${count} record${count === 1 ? "" : "s"}.`,
      net: (period: string, net: string, sales: string, expenses: string) =>
        `Money in minus money out ${period}: ${net} (sales ${sales}, expenses ${expenses}). That's from your records. It isn't profit.`,
      noExpensesNote: "No expenses were recorded, so this can't show profit.",
      missingDays: (n: number) => (n === 1 ? "1 day has nothing recorded." : `${n} days have nothing recorded.`),
      owed: (total: string, lines: string) => `Customers owe you ${total}: ${lines}.`,
      owedNone: "Nobody owes you right now.",
      overdue: (count: number, lines: string) => `${count} invoice${count === 1 ? " is" : "s are"} overdue: ${lines}.`,
      overdueNone: "No invoices are overdue.",
      overdueLine: (invoice: string, who: string, amount: string, due: string) => `${invoice} from ${who}, ${amount}, due ${due}`,
      record: (what: string, amount: string | null, on: string | null) =>
        `I've filled in ${what}${amount ? ` of ${amount}` : ""}${on ? ` for ${on}` : ""}. Check it and tap Save record. Nothing is saved until you do.`,
      aSale: "a sale",
      anExpense: "an expense",
      report: (period: string) => `Here is your report for ${period}.`,
      help: "I can tell you your sales, expenses, or money in minus money out for today, this week, this month or last month; who owes you; and which invoices are overdue. I can also fill in a sale or expense for you to check.",
    },
    report: {
      tab: "Report",
      periods: { today: "Today", week: "This week", month: "This month", last_month: "Last month" },
      range: (from: string, to: string) => (from === to ? from : `${from} to ${to}`),
      compared: (range: string) => `Compared with ${range}`,
      change: (now: string, before: string) => `${now} (before: ${before})`,
      noPrevious: "Nothing was recorded in the period before, so there's nothing to compare with.",
      invoicesTitle: "Invoices",
      issued: (count: number, total: string) => (count === 0 ? "No invoices issued in this period." : `${count} issued in this period, ${total} in total.`),
      collected: (amount: string) => `${amount} collected on invoices in this period (already in sales).`,
      owedNow: (amount: string, overdue: string) => `Owed to you now: ${amount}, of which ${overdue} is overdue.`,
      download: "Download records (CSV)",
      downloadHint: "Every record in this period, cancelled ones marked. Opens in Excel, Google Sheets or Numbers.",
      readAloud: "Read the report aloud",
      spoken: (period: string, sales: string, expenses: string, net: string) =>
        `Report for ${period}. Sales ${sales}. Expenses ${expenses}. Money in minus money out ${net}. This is from your records, not profit.`,
    },
    tabs: { money: "Sales and expenses", invoices: "Invoices", report: "Report" },
    inv: {
      owed: "Customers owe you",
      overdueCount: (n: number) => (n === 1 ? "1 invoice is overdue" : `${n} invoices are overdue`),
      noneOwed: "Nobody owes you right now.",
      newInvoice: "New invoice",
      newInvoiceHint: "Ask a customer to pay",
      byCustomer: "Who owes what",
      overduePart: (amount: string) => `${amount} overdue`,
      invoices: "Invoices",
      none: "No invoices yet.",
      status: { unpaid: "Unpaid", part_paid: "Part paid", paid: "Paid", cancelled: "Cancelled" },
      overdue: "Overdue",
      due: (day: string) => `Due ${day}`,
      issued: (day: string) => `Issued ${day}`,
      total: "Total",
      paid: "Paid so far",
      outstanding: "Still owed",
      items: "Items",
      howToPay: "How to pay",
      payments: "Payments received",
      receipt: "Receipt",
      recordPayment: "Record a payment",
      shareRequest: "Payment request",
      cancelInvoice: "Cancel invoice",
      cancelTitle: "Cancel this invoice?",
      cancelHint: "Only an invoice with no payments can be cancelled. It stays in the list, marked cancelled.",
      cancelledBecause: (reason: string) => `Cancelled: ${reason}`,
      notIncome: "An invoice is not income yet. Money counts as a sale when you record a payment.",
      // New invoice form
      customer: "Customer",
      newCustomer: "New customer",
      customerName: "Customer's name",
      customerPhone: "Customer's phone (optional)",
      addCustomer: "Add customer",
      category: "What is it for?",
      categories: { goods: "Goods", services: "Services" },
      item: "Item",
      qty: "Qty",
      price: "Price (GH₵)",
      addItem: "Add an item",
      removeItem: (n: number) => `Remove item ${n}`,
      issuedOn: "Invoice date",
      dueOn: "Due date",
      payNote: "How the customer can pay you (optional)",
      payNoteHint: "Your own words, e.g. your MoMo number and name. Check it carefully: customers will pay to it.",
      create: "Create invoice",
      // Payment form
      amountOwed: (amount: string) => `Still owed: ${amount}`,
      payAmount: "Amount received (GH₵)",
      payMethod: "How did they pay?",
      payDate: "Date received",
      savePayment: "Save payment",
      paymentOnly: "This records money you already received. Nothing is sent or taken.",
      // Sharing
      requestTitle: "Payment request",
      requestHint: "You send this yourself. The app doesn't message customers or collect money.",
      share: "Share",
      copy: "Copy text",
      copied: "Copied",
      sms: "Open in SMS",
      receiptTitle: (label: string) => `Receipt ${label}`,
      close: "Close",
    },
    msg: {
      request: (p: { customer: string; business: string; invoice: string; issued: string; total: string; paid: string | null; owed: string; due: string; items: string[]; howToPay: string | null }) =>
        [
          `Hello ${p.customer}, this is ${p.business}.`,
          `Invoice ${p.invoice} from ${p.issued}: ${p.total}.`,
          ...p.items,
          ...(p.paid ? [`Paid so far: ${p.paid}.`] : []),
          `Amount due: ${p.owed}, by ${p.due}.`,
          ...(p.howToPay ? [`How to pay: ${p.howToPay}`] : []),
          "Thank you.",
        ].join("\n"),
      receipt: (p: { business: string; label: string; customer: string; amount: string; method: string; day: string; invoice: string; total: string; cancelled: string | null }) =>
        [
          p.business,
          `Receipt ${p.label}`,
          `Received from ${p.customer}: ${p.amount} by ${p.method} on ${p.day}.`,
          `For invoice ${p.invoice} (total ${p.total}).`,
          ...(p.cancelled ? [`CANCELLED: ${p.cancelled}`] : []),
        ].join("\n"),
    },
    sheet: {
      saleTitle: "Record a sale",
      expenseTitle: "Record an expense",
      amount: "Amount (GH₵)",
      category: "Category",
      method: "How was it paid?",
      date: "Date",
      note: "Note (optional)",
      notePlaceholder: "For example: 3 bags of rice",
      save: "Save record",
      recordOnly: "This only records it. No money is sent or taken.",
      close: "Close",
      badAmount: "Enter an amount, like 25 or 25.50.",
      fromCommand: "Filled in from what you asked. Check every detail, then save.",
    },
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
    runsUntil: (date: string) => `Runs until ${date}`,
    eachTimeNote: "Asks you each time: this provider has no standing approvals, so every transfer waits for you to confirm it and approve the provider's prompt.",
    control: {
      title: "From the assistant",
      pause: "Pause",
      resume: "Turn back on",
      stopAll: "Pause all rules",
      change: "Change this rule",
      notNow: "Not now",
      ask: { pause: "Which rule should be paused?", resume: "Which rule should be turned back on?", change: "Which rule should change?" },
      askOne: { pause: "Pause this rule?", resume: "Turn this rule back on? Money can move again within its limits.", change: "Change this rule?" },
      stopAllAsk: "Pause every automatic rule? Nothing moves automatically until you turn them back on.",
      done: { pause: (name: string) => `${name} is paused.`, resume: (name: string) => `${name} is back on.`, stop_all: () => "Every rule is paused." },
      back: "Back to the assistant",
      none: {
        pause: (account: string | null) => (account ? `No rule using ${account} is running, so there's nothing to pause.` : "No rule is running, so there's nothing to pause."),
        resume: (account: string | null) => (account ? `No paused rule uses ${account}.` : "No rule is paused."),
        change: (account: string | null) => (account ? `No rule uses ${account}. You can create one instead.` : "You have no rules yet. You can create one instead."),
        stop_all: () => "No rule is running, so there's nothing to pause.",
      },
    },
    check: {
      button: "Check now",
      label: (account: string) => `Balance your phone shows for ${account} (GH₵)`,
      help: "This provider doesn't tell us your balance, so type the one you see in its menu or SMS. Never type your PIN.",
      submit: "Check",
      prepared: (amount: string) => `Ready to move ${amount}. Nothing moves until you approve it.`,
      review: "Review and approve",
      waiting: "A transfer from this rule is already waiting for you. Approve it or call it off first.",
      nothing: (reason: string) => `Nothing to move: ${reason}`,
    },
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
        `Turning it on asks ${provider} for a standing approval (mandate) if it offers one. If it doesn't (MTN MoMo, for example), each transfer waits for you to approve it on your phone. You will never be asked for your PIN here.`,
      editWarning: "Saving changes switches this rule off until you approve it again.",
      invalidAmount: "Enter an amount like 1,000 or 1000.50",
      dailyLimit: "Daily limit (GH₵)",
      dailyLimitHint: "The most it can move in one day. Needed before you can turn the rule on.",
      draftedTitle: "Filled in for you",
      chooseAccount: "Choose one",
      drafted: "This is filled in for you. Check every detail. Nothing is saved or switched on until you tap a button below.",
      draftedMissing: (parts: string[]) => `Still to fill in: ${parts.join(" and ")}.`,
      missingParts: { source: "which account to keep a limit on", destination: "where the extra should go", keep: "how much to keep" },
    },
  },
  receipt: {
    view: "View receipt",
    title: "Receipt",
    close: "Close",
    paid: "Payment successful",
    number: "Receipt number",
    date: "Date paid",
    amount: "Amount",
    fee: "Fee",
    total: "Total paid",
    to: "Paid to",
    number_phone: "Mobile number",
    account: "Account number",
    reference: "Reference",
    network: "Network",
    bank: "Bank",
    biller: "Biller",
    bundle: "Bundle",
    token: "Token (DEMO)",
    from: "From",
    providerReference: "Provider reference",
    transaction: "Transaction ID",
    cashFrom: "Cash from agent",
    cashBy: "Deposited with agent",
    intoWallet: "Into wallet",
    agentCode: "Agent code",
    agentArea: "Agent location",
    yourReference: "Your reference",
    demoNote: "Simulated payment for demonstration. No real money moved.",
    pinNote: "We never ask for your PIN, password or code.",
    share: "Share",
    download: "Download",
    copied: "Receipt copied. You can paste it anywhere.",
    shareFailed: "Couldn't share. Use Download instead.",
    loading: "Getting the receipt…",
    notReady: "The receipt isn't ready yet. It's issued once the provider confirms the payment.",
  },
  cash: {
    title: "Cash with an agent",
    demo: "DEMO: simulated wallets. Every agent here is fictional. Cash changes hands only between you and the agent.",
    withdraw: "Withdraw cash",
    deposit: "Deposit cash",
    wallet: "Wallet",
    bankNote: "Bank accounts can't be used with a mobile money agent.",
    amount: "Amount (GH₵)",
    amountError: "Enter an amount from GH₵1.00 to GH₵10,000.00.",
    agentCode: "Agent code",
    agentHelp: "The number on the agent's sign or ID card.",
    check: "Check agent",
    authorised: "Authorised agent",
    nearby: "Agents near you that serve this wallet",
    nearbyNone: "No agents in this demo serve this wallet.",
    serves: (networks: string) => `Serves ${networks}`,
    continue: "Continue",
    confirmTitle: (withdraw: boolean): string => (withdraw ? "Check before you withdraw" : "Check before you deposit"),
    agent: "Agent",
    area: "Where",
    youGet: "Cash you receive",
    youGive: "Cash you give the agent",
    fee: "Fee",
    feeNone: "GH₵0.00 (no charge to you in this demo)",
    debited: "Taken from your wallet",
    arrives: "Arrives in your wallet",
    yourReference: "Your reference",
    referenceHelp: "Tell the agent this reference.",
    confirmWithdraw: "Confirm and authorise",
    confirmDeposit: "Confirm deposit details",
    change: "Change details",
    cancel: "Cancel",
    approveTitle: "Approve on your provider's prompt",
    approveHelp: "Your provider asks for your PIN on its own screen. We never see it. Don't take any cash yet.",
    approved: "I've approved it",
    demoControls: "Demo controls (stand in for you on the provider's prompt)",
    simulateApprove: "Approve on provider prompt",
    simulateDecline: "Decline",
    depositTitle: "Give the agent your cash",
    depositHelp: (amount: string, reference: string) => `Give the agent ${amount} and tell them your reference ${reference}. They send it to your wallet from their phone. You don't approve anything, and no one should ask for your PIN.`,
    depositWait: "Wait for the confirmation before you leave.",
    checkArrived: "Check if it has arrived",
    notYet: "Not sent yet. Ask the agent to send it, then check again.",
    agentDemo: "Demo control (stands in for the agent)",
    agentSends: "Agent sends it",
    releaseTitle: "Confirmed: the agent can give you the cash",
    releaseHelp: (amount: string) => `Your provider confirmed the withdrawal. Collect ${amount} from the agent now and count it before you leave.`,
    holdTitle: "Not confirmed yet: don't take cash",
    holdHelp: "The agent should only hand over cash after your provider confirms. Wait, then check again.",
    failedTitle: "Not completed",
    failedHelp: "Nothing was taken from your wallet, or it is returned. No cash should change hands.",
    arrivedTitle: "Deposit received",
    arrivedHelp: (amount: string, wallet: string) => `${amount} arrived in your ${wallet}.`,
    depositPendingTitle: "Deposit not confirmed yet",
    depositPendingHelp: "The agent sent it, but the network hasn't confirmed yet. Keep your reference and check again.",
    checkAgain: "Check again",
    providerReference: "Provider reference",
    another: "Start another",
    backHome: "Back to Home",
    reportTitle: "Report a problem",
    reportHelp: "We send your references to support. A person follows up. Never write a PIN or code.",
    reasons: {
      cash_not_given: "The agent didn't give me the cash",
      money_not_arrived: "My deposit didn't arrive",
      charged_but_failed: "Money was taken but it failed",
      wrong_amount: "Wrong amount",
      other: "Something else",
    },
    reportNote: "What happened (optional)",
    send: "Send report",
    reported: (caseId: string) => `Reported. Your case number is ${caseId}.`,
  },
  queue: {
    openBills: "Open Bills",
    openCash: "Open Cash",
    openInsights: "Open Insights",
    openSafety: "Open Safety",
    reviewRule: "Review the rule",
    openRules: "Open Smart rules",
    next: (what: string) => `Next: ${what}`,
    skip: "Skip",
    waiting: (n: number) => (n === 1 ? "1 more request from your message" : `${n} more requests from your message`),
  },
  activityMenu: {
    title: "In your network's menu",
    ask: "Did it go through? I'll keep it in Activity.",
    yes: "It went through",
    no: "It didn't",
    saved: "Saved in Activity.",
    search: "Search: a name, number, network or amount",
    kind: { send: "Sent money", bill: "Paid a bill", bank_send: "Bank transfer", loan: "Loan", data: "Data bundle", cash_out: "Cash out", cash_in: "Cash deposit", airtime: "Airtime" },
    status: { started: "Started: did it go through?", successful: "Went through", failed: "Didn't go through", unknown: "Not sure: check your approvals before trying again" },
    by: { network: "the network's message", person: "you said" },
  },
  wallet: {
    title: "My MoMo wallet",
    explainPhone: "Link it for free: the app reads your network's MoMo messages (amount, who, new balance) on this phone. Your balance and history then stay up to date by themselves.",
    explainWeb: "Link it for free: paste one of your network's MoMo messages (the one with your new balance) in the chat. In the Android app it's automatic.",
    link: "Link my MoMo wallet (free)",
    linking: "Linking…",
    paste: "Paste a MoMo message",
    privacy: "Only messages from MTN MoMo, Telecel Cash and AT Money are read, never other texts, never a PIN or code. Turn it off any time.",
    asOf: (when: string) => `From the network's message at ${when}`,
    from: (who: string | null) => (who ? `From ${who}` : "Money in"),
    to: (who: string | null) => (who ? `To ${who}` : "Money out"),
    linkedPhone: "Linked: new MoMo messages on this phone are read as they arrive.",
    waiting: "Linked on this phone. No MoMo message from the last 30 days was found: your balance appears with your next MoMo message.",
    turnOff: "Turn off",
    linkedPasted: "Linked from the messages you pasted. In the Android app it's automatic.",
    unlink: "Unlink and delete what was read",
    numberLabel: "Your MoMo number",
    networkLabel: "Its network",
    fromSim: (net: string) => `${net}, from your SIM`,
    numberHint: "The number you signed in with is linked straight away; another number gets a code by text.",
    codeSent: (n: string) => `We texted a 6-digit code to ${n}. Type it here.`,
    codeShown: (c: string) => `Before launch the code is shown here: ${c}`,
    codeLabel: "The code from the text",
    cancel: "Cancel",
    next: "Link this number",
    verify: "Verify",
    verified: "your number",
    addNumber: "Add your MoMo number to finish linking",
    needMessagesPhone: "Number linked. For your balance and history, let the app read your network's MoMo messages.",
    needMessagesWeb: "Number linked. For your balance and history, paste one of your network's MoMo messages in the chat (in the Android app it's automatic).",
    readMessages: "Read my MoMo messages (balance and history)",
    linkErrors: { bad_phone: "That isn't a Ghana mobile number.", too_many_codes: "Three codes today already. Try tomorrow, or link the number you signed in with.", sms_unavailable: "Texts can't be sent right now. Link the number you signed in with, or try later.", wrong_code: "That code isn't right.", code_expired: "That code has expired. Go back and ask for a new one.", too_many_tries: "Too many wrong codes. Go back and ask for a new one.", no_code: "Ask for a code first.", unreachable: "Couldn't reach the server. Try again in a moment." } as Record<string, string>,
    activityTitle: "From your MoMo messages",
    confirmed: "Done · from the network's message",
    noPermission: "The phone didn't allow reading messages. You can allow it in Settings → Apps → Voice Finance → Permissions → SMS.",
    historyDenied: "Linked for new messages. To also read the last 30 days, allow reading messages in the phone's settings.",
    unavailable: "This app version can't read messages yet. Update the Android app.",
    unreachable: "Couldn't send them to the server just now. Check your internet and tap “Read my messages again”; new messages will still be read.",
    readAgain: "Read my messages again",
    read: (n: number) => `Read ${n} MoMo message${n === 1 ? "" : "s"} from the last 30 days.`,
    unreadable: (n: number) => `Found ${n} MoMo message${n === 1 ? "" : "s"} but couldn't read ${n === 1 ? "it" : "them"} yet. The next app update will read ${n === 1 ? "it" : "them"}; new messages are still watched.`,
    unlisted: (names: string) => `Messages that look like MoMo came from “${names}”, a sender name the app doesn't know yet. Tell us that name; the next update will read them by itself.`,
    onlySecret: (n: number) => `Found ${n} MoMo message${n === 1 ? "" : "s"}, all about a PIN or code, so none were read (on purpose). Your balance appears with your next MoMo payment.`,
  },
  spendCard: { title: "This month", count: (n: number) => `${n} payment${n === 1 ? "" : "s"} out: your MoMo messages, your menus and the app` },
  debts: {
    title: "Who owes who",
    empty: "Keep track of money lent and borrowed. Say “Ama owes me 50” or “I owe Kofi 20”. When they pay by MoMo, it's marked paid from the network's message.",
    start: "Add one in the chat",
    owedToMe: "Owed to you",
    iOwe: "You owe",
    paid: (paid: string, of: string) => `${paid} of ${of} paid`,
    note: "Your own record: no money moves and nobody is contacted.",
  },
  budgets: {
    title: "Monthly budgets",
    empty: "Set a monthly budget for food, transport, bills or anything else, and see how much is left. Say “set a 300 budget for food”.",
    start: "Set one in the chat",
    near: (left: string) => `Nearly there: ${left} left this month`,
    over: (by: string) => `Over by ${by} this month`,
    note: "Counts payments made here and your linked MoMo messages. A budget only warns you; it never stops a payment.",
  },
  susu: {
    title: "Susu",
    empty: "Keep count of your susu: what you've paid in and when it's your turn. Say “I pay 50 into my susu every week”.",
    start: "Add one in the chat",
    every: (amount: string, frequency: "daily" | "weekly" | "monthly") => `${amount} ${{ daily: "a day", weekly: "a week", monthly: "a month" }[frequency]}`,
    times: (n: number) => `paid ${n} time${n === 1 ? "" : "s"}`,
    received: (amount: string) => `You received ${amount}`,
    note: "The money is with your group or collector; the app only keeps count. A MoMo payment to the collector is counted from the network's message.",
  },
  goals: {
    title: "Savings goals",
    empty: "No goals yet. Tell me what you're saving for, like “Save 500 cedis for school fees by March”.",
    start: "Set a goal in the chat",
    by: (date: string) => `By ${date}`,
    note: "The money stays where you save it (your wallet, a bank or a susu). The app only keeps count of what you tell it.",
  },
  momoLine: {
    title: "Your MoMo line",
    network: "Your network: the assistant opens this network's MoMo menu. You can also say “My network is Telecel”.",
    sim: "SIM for MoMo",
    simAsk: "The SIM with the number you signed in with; if the phone can't tell, it asks the first time.",
    change: "Change",
  },
  iphoneHint: {
    title: "Add Voice Finance to your Home Screen",
    body: "Tap the Share button below, then “Add to Home Screen”. It then opens like an app.",
    close: "Close",
  },
  networks: {
    title: "Networks",
    intro: "Choose MTN, Telecel or AT to see what its mobile money menu does. Your network is the one the assistant uses; change it any time here or by saying “My network is Telecel”.",
    yours: "Your network",
    others: "Other networks",
    link: {
      eyebrow: "Link your MoMo",
      title: "Your mobile money",
      looksLike: (phone: string, network: string) => `${phone} looks like ${network}. Is that right? Numbers moved to another network keep their old start, so please check.`,
      pick: (phone: string) => `Which network is ${phone} on?`,
      yes: (network: string) => `Yes, ${network}`,
      other: "Another network",
      safe: "Your money stays in your wallet. Every payment is confirmed here first, and you type your PIN only on your network's own screen.",
      done: (network: string) => `Linked: ${network}. Ask me to send, buy airtime or data, pay a bill or check your balance.`,
    },
    use: (name: string) => `Use ${name}`,
    services: { send: "Send money", balance: "MoMo balance", airtime: "Airtime balance", data: "Buy data", bills: "Pay bills", loan: "Loans", cash: "Cash with an agent" },
    followMenu: (name: string) => `${name} doesn't publish the steps: open the code and follow the menu.`,
    notPublished: (name: string) => `${name} doesn't publish this on its own site, so it isn't offered.`,
    source: {
      official: (name: string) => `From ${name}'s own site.`,
      owner: (name: string) => `Given by the app's owner (a ${name} customer); not on ${name}'s site.`,
      menu: (name: string) => `${name}'s code; the steps aren't published.`,
    },
    ask: "Do it in the chat",
    pin: "Your PIN only goes into the network's own screen. This app never sees it.",
    open: "Networks",
    openHelp: "MTN, Telecel or AT: everything each one does, and which is yours",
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
    typeConnecting: "Connecting to the server… After a quiet spell this can take up to a minute.",
    typeDemoRules: "Demo understanding: simple keyword rules, not AI. Amounts as digits.",
    typeRules: "Understands short, simple sentences (not AI). Write amounts as digits.",
    micReal: "Real microphone · English only for now.",
    micRealTwi: "Real microphone · Twi, through Khaya AI.",
    micScripted: "The microphone plays demo phrases here.",
    micTurnOff: "Turn off voice",
    correctLabel: "Change the amount",
    correctPlaceholder: "e.g. make it 150 cedis",
    correctHint: "You'll get a new fee and confirm again. To change the person or account, cancel.",
    balanceUnavailable: "Balance unavailable",
    route: {
      fee: (fee: string) => `Fee ${fee}`,
      cheapest: "Cheapest",
      arrival: { instant: "arrives instantly", within_minutes: "can take a few minutes" },
      status: {
        ok: "",
        insufficient: "Not enough money for this",
        over_limit: "Over this account's limit for one payment",
        unavailable: "Provider not answering",
        not_possible: "Can't pay this from here",
      },
      note: "Each fee is the account provider's own quote for this payment. You choose; I never switch accounts for you.",
      how: {
        named: "The account you named",
        default: "Your default account",
        chosen: "The account you chose",
        cheapest: "Picked because you asked for the lowest fee",
      },
      cheapestOf: (count: number) => `cheapest of ${count} accounts that can pay`,
      cheaper: (name: string, saving: string, fee: string, arrival: string | null) => `${name} would cost ${saving} less (fee ${fee}${arrival ? `, ${arrival}` : ""}).`,
      useCheaper: (name: string) => `Pay from ${name} instead`,
    },
    risk: {
      title: "Stop and check: this could be a scam",
      cautionTitle: "Please check before you confirm",
      notProof: "This is a warning from simple checks, not proof. Only you can decide.",
      signal: {
        new_recipient: "You haven't paid this person from this app before.",
        name_mismatch: "The registered name is different from the name you expected.",
        large_new_recipient: (amount: string) => `${amount} is a large first payment to someone new.`,
        unusual_amount: (amount: string, typical: string) => `${amount} is much more than you usually send (usually about ${typical}).`,
        rapid_payments: (count: number, minutes: number) => `This is payment number ${count} in ${minutes} minutes.`,
        new_device: (_hours: number) => "This phone signed in to your account less than a day ago.",
        failed_sign_ins: (count: number) => `This phone signed in less than a day ago, after ${count} wrong sign-in codes.`,
        recent_declines: (count: number, minutes: number) => `${count} payments were declined on the provider's prompt in the last ${minutes} minutes.`,
        scam_words: {
          refund_mistake: "Your words sound like a \"money sent by mistake, send it back\" request. Scammers often use this.",
          prize: "Your words mention a prize or winnings. Real prizes never ask you to pay first.",
          impersonation: "Your words mention a network, bank or agent asking for money. They never ask you to send money to a person.",
          investment: "Your words mention an investment or doubling money. Promises of quick profit are a common scam.",
          unlock_fee: "Your words mention a fee to unlock or release money. That is a common scam.",
        },
      },
      tips: [
        "Check your own balance or statement before sending anything back.",
        "Call the person on a number you already know, not one they gave you.",
        "Your network, bank and agents will never ask for your PIN or ask you to send money to a person.",
      ],
      acknowledge: "I know and trust this person, and nobody is telling me what to pay.",
      acknowledgeFirst: "Tick the box above to confirm, or report it.",
      report: "Report a scam",
      reportHint: "Stops this payment (nothing has been sent) and keeps a report for review. The other person isn't told.",
    },
    muteReplies: "Mute spoken replies",
    unmuteReplies: "Read replies aloud",
    consentTitle: "Use your voice?",
    consentBody: [
      "Your browser turns your speech into text. In Chrome, the audio goes to Google to do this.",
      "We never keep recordings. Only the text is used to prepare your request.",
      "The microphone turns off while you approve a payment. Never say a PIN, password or code.",
      "In Twi, the recording goes through our server to Khaya AI to be turned into text. Khaya doesn't train on it and deletes it within 30 days.",
      "You can turn voice off at any time.",
    ],
    consentAllow: "Allow microphone",
    consentLater: "Not now, I'll type",
    tryPhrase: "Try saying",
    tapToSpeak: "Tap to speak",
    aiOn: "AI assistant on: say it your own way, in English, Twi or both.",
    noPhoneVoice: "Your phone has no voice for spoken replies. Install or update “Speech Services by Google” from the Play Store, then reopen the app.",
    homeAsk: "How can I help you today?",
    homeAskNamed: (name: string) => `Hi ${name}, how can I help you today?`,
    chat: {
      intro: "I'm your money assistant. Type or speak, in English or Twi, and I'll get it ready. Nothing moves until you approve it on your phone.",
      suggestions: "Try",
      help: "What can you do?",
      balance: "Show my balance",
      spent: "How much did I spend this week?",
      airtime: "Check my airtime",
      send: "Send money",
      sendPrefill: "Send ",
      scanBill: "Scan a bill or receipt",
      buyAirtime: "Buy airtime",
      airtimePrefill: "Buy 5 cedis airtime for ",
      callSomeone: "Call someone",
      callPrefill: "Call ",
      goals: "Savings goals",
      goalsAsk: "My goals",
      photoPay: (number: string, amount: string) => `📷 From the photo: pay${amount} to ${number}`,
      photoMerchant: (id: string, amount: string) => `📷 From the photo: pay${amount} to MoMo Pay merchant ${id}`,
      scanReading: "Reading the bill on your phone… (the photo stays on your phone)",
      scanNoPayee: (amount: string) => `I can see a total of ${amount}, but not who to pay: there's no MoMo number or MoMo Pay merchant ID on it. Take a photo of the shop's MoMo Pay sticker, or say, for example, "Send ${amount.replace("GH₵", "")} cedis to 024 123 4567".`,
      scanUnreadable: "I couldn't read that bill. Try a sharper photo in good light, or tell me the biller, account number and amount.",
      newChat: "New chat",
      title: "Assistant",
    },
    homeAskHint: "Tap and speak in English or Twi",
    listening: "Listening…",
    processing: "Working on it…",
    understanding: "Understanding…",
    talking: "Talking: I'll listen after each reply. Say “stop” to end.",
    endTalk: "End",
    mode: {
      toggle: "Voice mode",
      title: "Voice mode",
      listening: "Listening",
      thinking: "Thinking",
      speaking: "Speaking",
      paused: "Tap the orb to talk",
      hint: "Say what you need, or “stop” to finish.",
      you: "You",
      mute: "Mute",
      unmute: "Unmute",
      end: "End",
      type: "Type",
      details: "See details",
      orb: "Talk",
    },
    stop: "Stop",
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
    account: "Account number",
    bank: "Bank",
    from: "From",
    to: "To",
    fee: "Transaction fee",
    total: "Total payable",
    confirmAndAuthorise: "Confirm and authorise",
    plain: {
      title: "Please confirm",
      sentence: (amount: string, name: string, ending: string, network: string, bank: boolean) =>
        bank ? `Send ${amount} to ${name}, account ending ${ending} at ${network}?` : `Send ${amount} to ${name}, ending ${ending}, on ${network} Mobile Money?`,
      costs: (from: string, fee: string, total: string) => `From ${from}. Fee ${fee}, total ${total}.`,
      reference: (note: string) => `Reference: “${note}”.`,
      pin: "Your network will ask for your PIN on your phone. I never see it.",
      send: (name: string) => `Send to ${name}`,
      details: "Show details",
      sayYesNo: "Say or type yes or no, or tap.",
      box: "Yes, no, or a new amount",
      notes: ["Food", "Transport", "School fees", "Rent", "Gift"],
      skip: "Skip",
      noteBox: "Type the reference",
    },
    call: { title: "Call", button: "Call", note: "Your phone's dialer opens with the number. You press call; the app never calls by itself." },
    ussd: {
      titles: { send: "Send with your MTN MoMo menu", balance: "Check your MoMo balance", momo: "Use your MTN MoMo menu", airtime_balance: "Check your airtime", data: "Buy data", mashup: "MTN Mashup", bill: "Pay a bill with your MTN MoMo menu", bank_send: "Send with your bank's menu", bank_balance: "Check your bank balance", loan: "MoMo loans", cash_out: "Cash out at an MTN MoMo agent", cash_in: "Deposit cash at an MTN MoMo agent", airtime: "Buy airtime with your MTN MoMo menu" },
      // The safe way with an agent. The networks don't publish their cash-out menu steps, so none are given.
      cashOutSteps: [
        "Go to an authorised MTN MoMo agent (a branded kiosk or shop). Tell them the amount; never tell anyone your PIN.",
        "Approve only on your own phone, and only for the amount you asked for. Read the agent's name and the amount before you type your PIN.",
        "Count the cash before you leave, and wait for MTN's own confirmation message (from MTN, not from the agent's phone).",
      ],
      cashInSteps: [
        "Go to an authorised MTN MoMo agent. Give the cash and your own number; the agent sends it to your wallet.",
        "Check the number the agent types before they send.",
        "Wait for MTN's own confirmation message before you leave (from MTN, not from the agent's phone). No PIN is needed to receive.",
      ],
      cashOutMenu: "If the agent asks you to start the withdrawal yourself, open your MoMo menu and follow MTN's prompts.",
      telecelAtm: "Telecel Cash also does cash from an ATM without a card: *110# → Withdraw Cash → From ATM gives a voucher for 10 minutes, at Ecobank and Absa ATMs. Generate it only when you're at the ATM, and never share it.",
      noAgentList: "I can't show nearby agents yet: no network shares its agent list with this app.",
      airtimeFor: "For",
      ownNumber: "Your own number",
      bundle: "Bundle",
      bundlePicked: "The phone chooses it on the network's own list if it's there; otherwise it shows you the list. You approve with your PIN.",
      bundleTip: "Tip: say the bundle with your request (for example \"buy 1GB data\" or \"weekly bundle\") and the phone chooses it for you in the menu.",
      toBank: "To bank",
      accountNumber: "Account number",
      bankFollow: (bank: string) => `Tap the button, press call, and follow ${bank}'s menu: choose a transfer to another bank (GIP), then type the bank, account number and amount below when asked.`,
      bankBalanceFollow: (bank: string) => `Tap the button, press call, and choose the balance option in ${bank}'s menu.`,
      bankPin: (bank: string) => `Your PIN only goes into ${bank}'s screen. This app never sees it. Your bank's USSD must be set up for your account (ask your bank if it isn't).`,
      bankSource: { official: "", press: "This code is from news reports, not the bank's own site: check it if it doesn't open.", third_party: "This code is from public lists, not the bank's own site: check it if it doesn't open." },
      biller: "Bill",
      theBill: "the bill",
      account: "Meter or account number",
      // Each network's own bill steps (mtn.com.gh products page and help centre; telecel.com.gh). AT: none published.
      billSteps: {
        mtn: (biller: string) => ["Choose “MoMo Pay & Pay Bill”, then “Pay Bill”.", `Choose ${biller}, then follow MTN's prompts (meter or account number, amount).`, "Type your MoMo PIN on MTN's screen to approve."],
        telecel: (biller: string) => ["Choose “Make Payments”, then “Pay Bill”.", `Choose ${biller} if it's listed, then follow Telecel's prompts.`, "Type your Telecel Cash PIN on Telecel's screen to approve."],
        at: null,
      },
      telecelEcg: "For ECG, Telecel's own help points to the Telecel Play app.",
      open: (code: string) => `Open ${code}`,
      number: "Number to type",
      amount: "Amount",
      reference: "Reference",
      copy: "Copy",
      copied: "Copied",
      // MTN's steps, from the payment-rails catalog (app/src/voice/guided.ts) with the person's details.
      guide: {
        intro: "Tap the button and press call, then in MTN's menu:",
        choose: (option: string) => `Choose “${option}”.`,
        otherNetworks: "If they aren't on MTN, choose “Other Networks” instead of “MoMo User”.",
        phone: (n: string) => `Type ${n}.`,
        phoneAgain: (n: string) => `Type ${n} again to confirm.`,
        amount: (a: string) => `Type ${a}.`,
        reference: (r: string) => `Type the reference “${r}”.`,
        pin: "Type your MoMo PIN on MTN's screen to approve.",
        securityCode: "MTN shows you a code: use it yourself and never share it.",
        wait: "Wait for MTN's confirmation message.",
      },
      follow: "Tap the button, press call, and follow MTN's prompts on your screen.",
      pin: "Your PIN only goes into MTN's screen. This app never sees it.",
      notHere: "This happens in MTN's menu, so it won't appear in Activity here.",
      iphone: (code: string) => `If nothing opens (some iPhones), dial ${code} yourself.`,
      iphoneNoAuto: "On iPhone, Apple doesn't let any app or website dial MTN codes or fill in the menu by itself. That works in the Voice Finance app on Android.",
      whichNetwork: "Your mobile money network",
      networkNote: (name: string) => `Using your ${name} menu. Another network? Say “My network is MTN”, “Telecel” or “AT”.`,
      manualOnly: (name: string) => `On ${name}, the phone opens the menu and you go through it yourself. Filling it in by itself works on MTN only for now.`,
      opening: (code: string) => `Opening ${code} on your phone…`,
      copiedNumber: "The number is copied: paste it when MTN asks for it.",
      computer: "This opens your phone's dialer, so it only works on a phone. On a computer, open this site on your Android phone, or dial the code on your phone.",
      confirm: { title: "Please confirm", pinNote: "I'll stop at the PIN for you. You type your PIN on MTN's screen.", send: "Send", pay: "Pay", buy: "Buy", cancel: "Cancel", network: "Network", fee: "Fee", feeShown: (net: string) => `${net} shows it before your PIN`, repeat: (min: number) => `You started this same payment ${min} minute${min === 1 ? "" : "s"} ago. Check it didn't already go through before you send it again.`, checkBill: "Check what I read from the bill before you pay." },
      native: {
        asking: (code: string) => `Asking MTN (${code})…`,
        filling: "Filling in MTN's menu for you…",
        pin: "MTN is asking for your PIN. Type it on MTN's screen to approve. I never see your PIN.",
        result: "MTN says:",
        lost: "I couldn't follow MTN's menu from here. Please carry on yourself on MTN's screen.",
        menusOff: (code: string) => `I opened ${code} for you to do yourself. To have me fill in MTN's menu next time, turn on “Voice Finance: fill in MTN menus” in Accessibility.`,
        turnOn: "Turn on menu filling",
        noPermission: "Allow Voice Finance to make phone calls, so it can dial MTN for you.",
        failed: "MTN didn't answer. Try again, or open it yourself.",
        spokenResult: (text: string) => `MTN says: ${text}`,
        sayChoice: "Say your choice: the phone read MTN's options aloud and is listening.",
        // Guided menus (Android 0.3.7+): the phone says these between MTN's options.
        guided: { choose: "Which one? Say the number or its words.", again: "I didn't catch that. Please say it again.", tapIt: "Please tap it yourself on MTN's screen.", answer: "What should I type? Say it, digit by digit.", chooseShort: "Say your choice. Or say: read them." },
        getApp: "Get the Voice Finance Android app: it dials and fills in MTN's menu by itself, up to your PIN.",
        handoff: "This step is yours: do it on MTN's screen. I don't type one-time codes or press the final Confirm.",
        carrierError: "MTN said no, so nothing was sent. I won't try again by myself:",
        pendingCheck: "MTN's session broke after the amount, so the money may or may not have gone. Before trying again, check *170# → My Wallet → My Approvals. I won't send it again by myself.",
        blocked: "I never do this one (changing your PIN, upgrading your profile or linking a bank). Please do it yourself in *170#.",
        card: {
          title: "Voice Finance",
          working: "Going through MTN's menu…",
          chose: "Chose: {x}",
          number: "Typed the number",
          amount: "Typed the amount",
          reference: "Typed the reference",
          pinBefore: "MTN shows:",
          pinAfter: "If that's right, enter your PIN. If not, press Cancel. I never see or type your PIN.",
          result: "MTN says:",
          lost: "I couldn't follow MTN's menu. Please carry on yourself on MTN's screen.",
          failed: "MTN said no. Nothing was sent.",
          pendingCheck: "MTN's session broke after the amount. The money may or may not have gone. Before trying again, check *170# → My Wallet → My Approvals. I won't send it again by myself.",
          handoff: "Please do this step yourself on MTN's screen.",
          close: "Close",
        },
      },
    },
    changeAmount: "Change amount",
    changedNotice: "Details changed. Please review and confirm again.",
    approvalTitle: "Provider approval",
    approvalDemo: "Demo: simulated provider prompt",
    approvalBody: (provider: string, total: string, name: string) =>
      `${provider} will ask you to approve ${total} to ${name} on its own prompt on your phone.`,
    neverShared: "This app never sees, hears or stores your PIN. The microphone is off.",
    simulateApprove: "Simulate approval",
    simulateDecline: "Simulate decline",
    approvalOnPhone: "On your phone",
    checkApproved: "I've approved it",
    notApprovedYet: "Not approved yet. Approve it on your phone, then tap \"I've approved it\".",
    cancelPayment: "Cancel payment",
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
  notSharedTotal: "Ɛnka ho: provider no mma yɛnhunu sika a ɛwɔ akawnt yi mu",
  balanceNotShared: "Wɔmma yɛnhunu sika no",
  screenLoad: {
    loading: "Ɛrebue…",
    offline: "Wobue saa krataafa yi kan a, ɛhia intanɛt. Hwɛ wo data anaa Wi-Fi na san sɔ hwɛ.",
    retry: "San sɔ hwɛ",
    back: "San kɔ Fie",
  },
  hideBalance: "Fa sika no sie",
  showBalance: "Kyerɛ sika no",
  notifications: "Nkra",
  unread: "a wonkenkanee",
  scan: {
    open: "Scan code na tua",
    title: "Scan na tua",
    demo: "Demo: adetɔnfoɔ a yɛayɛ no wɔ aseɛ ha nkoaa na wobɛtumi atua wɔn. GhQR adetɔnfoɔ ankasa hia tua ho adamfo (yɛmpaw no nnya).",
    camera: "Fa camera no di dwuma",
    cameraStop: "Dum camera no",
    cameraHint: "Kyerɛ camera no adetɔnfoɔ no QR code no so.",
    photo: "Paw code bi mfonini",
    photoHint: "Wɔkenkan mfonini no wɔ fon yi so; wɔnkora so na wɔmfa nkɔ baabiara.",
    noReader: "Browser yi ntumi nkenkan QR code mfi camera anaa mfonini mu. Sɔ Chrome wɔ Android so hwɛ, anaa fa code no nsɛm hyɛ aseɛ ha.",
    noCamera: "Camera no annyɛ adwuma. Hwɛ browser no camera kwan, anaa paw mfonini.",
    notFound: "Yɛanhu QR code biara wɔ mfonini no mu. San yɛ bio, bɛn ho na hann pa wɔ hɔ.",
    paste: "Anaa fa code no nsɛm hyɛ ha",
    read: "Kenkan code no",
    samples: "Demo codes a wobɛsɔ ahwɛ",
    sample: {
      static: "Esi's Provisions (wo na wobɛkyerɛw sika dodoɔ)",
      dynamic: "Kofi's Chop Bar (GH₵45.50, bill INV-2041)",
      mismatch: "Code a din foforɔ wɔ so",
      unknown: "Adetɔnfoɔ a yɛmmoa no",
      damaged: "Code a asɛe",
    },
    tabs: { qr: "QR code", bill: "Bill anaa invoice" },
    bill: {
      intro: "Fa bill a wonya wɔ krataa so, SMS anaa email so. Wobɛhwɛ biribiara ansa na wɔatua hwee.",
      photo: "Paw bill no mfonini",
      photoQr: "Yɛahu QR code wɔ bill no so: kenkan no wɔ aseɛ ha.",
      photoNote: "Yɛntumi nkenkan nsɛm a ɛwɔ mfonini mu nnya (yɛmpaw kenkan adwumayɛfoɔ biara). Ma mfonini no nkɔ so mma na kyerɛw nsɛm no wɔ aseɛ ha. Ɛtena fon yi so; wɔmfa nkɔ baabiara.",
      paste: "Anaa fa bill no nsɛm hyɛ ha (efi SMS anaa email mu)",
      find: "Hwehwɛ nsɛm no",
      samples: "Demo bills a wobɛsɔ ahwɛ",
      sample: {
        ecg: "ECG postpaid SMS",
        water: "Ghana Water email",
        invoice: "Adetɔnbea invoice",
        partial: "Bill a sika dodoɔ nni so",
        scam: "\"Final notice\" a ɛyɛ ahiahia",
      },
      details: "Hwɛ nsɛm no",
      found: "Yɛahu wɔ bill no mu: hwɛ so",
      missing: "Ɛnni hɔ: yɛsrɛ wo kyerɛw",
      biller: "Biller",
      chooseBiller: "Paw biller no",
      reference: "Akawnt, mita anaa invoice nɔma",
      amount: "Sika dodoɔ (GH₵)",
      notes: {
        several_amounts: "Sika dodoɔ pii wɔ bill no so. Kyerɛw deɛ wopɛ sɛ wotua.",
        reference_invalid: "Nɔma a ɛwɔ bill no so nteɛ mma biller yi. Hwɛ na kyerɛw bio.",
        asks_to_send_to_phone: "Nsɛm yi ka sɛ fa sika kɔ fon nɔma bi so. Wɔtua bill ankasa ma biller no, ɛnyɛ obi fon nɔma. Ebia ɛyɛ nnaadaa. Biller a wobɛpaw no nkoaa na yɛbɛtua.",
      },
      nothing: "Yɛanhu bill nsɛm biara wɔ nsɛm no mu. Paw biller no na kyerɛw.",
      continue: "Kɔ so na tua",
      next: "Afei biller no bɛhwɛ nɔma no. Wobɛpaw akawnt, ahwɛ ka no, asi so dua, na woapene so wɔ wo provider ankasa prompt so.",
    },
    result: "Deɛ code no ka",
    pays: "Ɛtua",
    verified: "Adetɔnfoɔ a wɔakyerɛw ne din",
    nameOnCode: "Din a ɛwɔ code no so",
    city: "Kurom",
    amount: "Sika dodoɔ",
    amountMissing: "Ɛnni code no mu: wo na wobɛkyerɛw",
    reference: "Reference",
    none: "Biribiara nni hɔ",
    unsupported: "Yɛntumi ntua adetɔnfoɔ yi nnya: ɔnni yɛn adetɔnfoɔ din krataa so, enti yɛntumi nhwɛ onipa a sika no bɛkɔ ne nkyɛn. Wɔantua hwee.",
    errors: {
      not_a_payment_code: "Eyi nyɛ adetɔnfoɔ tua code.",
      damaged: "Code yi asɛe anaa wɔasesa. Bisa adetɔnfoɔ no foforɔ.",
      not_cedis: "Code yi nyɛ Ghana sidi.",
      not_ghana: "Code yi yɛ adetɔnfoɔ a ɔwɔ Ghana akyi.",
      bad_amount: "Yɛntumi nkenkan sika dodoɔ a ɛwɔ code yi mu.",
    },
    continue: "Kɔ so na tua",
    next: "Afei wobɛpaw akawnt, ahwɛ ka no na woasi so dua. Ɛno akyi, pene so wɔ wo provider ankasa prompt so.",
  },
  safety: {
    title: "Ahobammɔ ne nnaadaa",
    open: "Ahobammɔ ne nnaadaa",
    openHint: "Sisi sika soma, bɔ nnaadaa ho amanneɛ, afotuo",
    demoNote: "Browser demo: sisi ne amanneɛbɔ tena tab yi mu na wɔmfa nkɔ baabiara.",
    status: {
      active: "Sika soma reyɛ adwuma",
      activeHint: "Sɛ wo fon ayera anaa obi foforɔ rede wo akawnt di dwuma a, sisi sika soma. Sika betumi aba ara.",
      self: (until: string | null) => (until ? `Woasisi sika soma kɔsi ${until}` : "Woasisi sika soma kɔsi sɛ wobɛsan abue"),
      automatic: (until: string | null) => `Yɛasisi sika soma${until ? ` kɔsi ${until}` : ""} ama wo ahobammɔ`,
      automaticHint: "Wɔpoo tua pii wɔ provider prompt no so. Sɛ ɛnyɛ wo a, bɔ ho amanneɛ wɔ aseɛ ha, na yi fon a wonnim fi mu wɔ Profile. Sisi yi bɛba awieeɛ ankasa; wontumi nnum ntɛm wɔ ha.",
      pausedHint: "Tua, ka ne sika a woyi fi agent hɔ agyina. Sika a ɛba, wo sika dodoɔ ne abakɔsɛm da so yɛ adwuma, ne mmara a ɛda wo ankasa akawnt ntam nso.",
    },
    pause: "Sisi sika soma",
    durations: { "1h": "Dɔnhwerew 1", "24h": "Dɔnhwerew 24", until_resumed: "Kɔsi sɛ mɛsan abue" },
    resume: "San bue sika soma",
    reportTitle: "Bɔ nnaadaa anaa mfomsoɔ dwumadie ho amanneɛ",
    reportHint: "Wo amanneɛbɔ kɔ nhwehwɛmu kuo a wɔama wɔn tumi. Ɛnyɛ adanseɛ, na wɔnka nkyerɛ onipa foforɔ no.",
    reasons: {
      scam_warning: "Tua bi a ɛte sɛ nnaadaa",
      pressured: "Obi hyɛɛ me anaa ɔdaadaa me ma metuaeɛ",
      unknown_person: "Minnim tua bi anaa onipa no",
      account_misuse: "Ebia obi foforɔ rede m'akawnt di dwuma",
      other: "Biribi foforɔ",
    },
    send: "Fa amanneɛbɔ no kɔ",
    sent: "Yɛanya wo amanneɛbɔ no. Wɔbɛhwɛ mu.",
    misuseTip: "Sisi sika soma wɔ soro ha nso, na yi fon biara a wonnim fi mu wɔ Profile → Wo nnwinnade.",
    reportsTitle: "Wo amanneɛbɔ",
    reportStatus: { open: "Ɛretwɛn nhwehwɛmu", reviewed: "Wɔahwɛ mu" },
    tipsTitle: "Sɛnea wobɛbɔ wo ho ban",
    tips: [
      "Obiara a ɔfiri wo network, bank anaa app yi mu remmisa wo PIN, password anaa code. Nka no dendeenden da, mpo nkyerɛ ɔboafoɔ no.",
      "\"Mede sika kɔmaa wo mfomsoɔ so, san de ma me\": hwɛ wo ankasa wo sika anaa statement kane. Nnaadaafoɔ yɛ saa nkra yi atorɔsɛm.",
      "Nkonim ne promo ankasa mmisa wo sɛ tua ka kane da.",
      "Bɔhyɛ sɛ wo sika bɛyɛ mmɔho anaa mfasoɔ a ɛyɛ pi yɛ nnaadaa.",
      "Sɛ obi rehyɛ wo ma woayɛ ntɛm anaa ɔrebɔ wo hu a, gyina. Frɛ no wɔ nɔma a wonim dada so.",
      "Fa wo fon to so. Sɛ ɛyera a, sisi sika soma wɔ ha na frɛ wo network ma wɔmmɔ SIM no ano.",
    ],
    notProof: "Kɔkɔbɔ a ɛwɔ app yi mu firi nhwehwɛmu kakraa bi mu. Ɛnyɛ adanseɛ sɛ obi ayɛ bɔne.",
    errors: {
      already_paused: "Woasisi sika soma dada.",
      automatic_pause: "Sisi yi bɛba awieeɛ ankasa. Wontumi nnum ntɛm wɔ ha.",
      failed: "Ɛanyɛ yie. San yɛ bio.",
    },
  },
  notices: {
    markAll: "Kenkan ne nyinaa",
    serviceTitle: "Dwumadie ho amanneɛbɔ",
    serviceSafe: "Efi app kuo no hɔ. Amanneɛbɔ biara mmisa wo PIN, na enni link anaa nɔma a wobɛfrɛ.",
    empty: "Hwee nni ha nnya. Sika a wode kɔ, sika a ɛba ne wo mmara bɛda ha.",
    demo: "Demo nkra a wɔyɛɛ wɔ mfiri yi so. Sɛ wode “Dev API server” di dwuma a, server no na ɛyɛ bere a sika akɔ, sika aba anaa mmara bi ayɛ adwuma.",
    deviceTitle: "Nkra wɔ mfiri yi so",
    deviceBody: "Kyerɛ nkra foforɔ bere mpo a tab yi mmue. Wo browser bɛbisa kan.",
    deviceHidden: "Wode wo sika dodoɔ asie, enti nkra no renkyerɛ sika dodoɔ.",
    deviceDenied: "Wo browser amma ho kwan. Wobɛtumi asesa wɔ browser no site settings mu.",
    pushBody: "Kyerɛ nkra foforɔ wɔ fon yi so, bere mpo a app no ato mu. Wo browser bɛbisa kan.",
    pushFailed: "Nkra bɛba bere a app no abue, nanso browser yi antumi anhyɛ nkra a ɛba bere a ato mu no ase.",
    spokenTitle: "Kenkan nkra foforɔ dennen",
    spokenBody: "Bere a app no abue no, fon yi nne bɛkenkan nkra foforɔ dennen. Dum no wɔ baabi a nnipa dɔɔso.",
    spokenHidden: "Yɛnkenkan sika dodoɔ dennen bere a woakata wo sika so.",
    spokenNoVoice: "Fon yi nni kasa yi nne, enti yɛkyerɛ nkra no, yɛnkenkan.",
    spokenOn: "Yɛbɛkenkan nkra foforɔ dennen.",
  },
  demoMode: "Demo Mode",
  liveMode: "Live",
  notLiveYet: {
    back: "San w'akyi",
    title: "Ɛnnya mmaeɛ",
    bills: "Sɛ wobɛtua bills, airtime ne data a, ɛhia ɔfekuo a wɔboa wɔ bills tua mu. Ɛbɛba akyiri yi.",
    cash: "Sika a wode bɛto mu anaa wobɛyi afiri agents nkyɛn no hia agents nkitahodie no. Ɛbɛba akyiri yi.",
    scan: "Sɛ wobɛtua sotɔɔ bi denam ne code a wobɛ scan so a, ɛhia ɔfekuo a ɔboa wɔ sika tua mu. Ɛbɛba akyiri yi.",
    agent: "Agent mode hia mobile money networks no agent dwumadie. Ɛbɛba akyiri yi.",
  },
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
  cancelled: "Wɔagyae",
  nav: { home: "Fie", activity: "Nea woayɛ", voice: "Kasa", automation: "Mmara", profile: "Wo ho", chat: "Nkɔmmɔ", money: "Sika" },
  voicePrompt: "Dɛn na wopɛ sɛ woyɛ nnɛ?",
  typeEntry: "Kyerɛw deɛ wopɛ mmom",
  offline: {
    title: "Sika a wobɛsoma akyiri yi",
    explain: "Kyerɛw sika a wopɛ sɛ wosoma seesei, sɛ intanɛt nni hɔ mpo a. Ɛtena fon yi so. Biribiara nkɔ kosi sɛ intanɛt bɛba na woasoma: ɛno na wobɛhunu din ne ka no, asi so dua, na woapene wɔ wo provider prompt so sɛdeɛ ɛteɛ.",
    needsConnection: "Intanɛt nni hɔ. Ɔboafoɔ, sika soma, bills ne sika ne agent hia intanɛt. Wobɛtumi akyerɛw sika bi ha na woasoma akyiri yi.",
    newTitle: "Siesie sika soma",
    who: "Hwan na wobɛtua no",
    anotherNumber: "Fon nɔma foforɔ",
    phone: "Fon nɔma",
    amount: "Sika dodoɔ (GH₵)",
    from: "Tua firi",
    chooseLater: "Paw berɛ a wobɛsoma",
    accountGone: "Akawnt no nni hɔ bio: paw berɛ a wobɛsoma",
    note: "Nsɛm tiawa (wopɛ a)",
    save: "Kora na soma akyiri yi",
    saved: "Ɛwɔ fon yi so. Biribiara nkɔɔ.",
    nothingSent: "Sɛ wokora a, sika nkɔ na yɛnkasa nkyerɛ wo provider.",
    listTitle: (n: number) => (n === 1 ? "Sika 1 retwɛn" : `Sika ${n} retwɛn`),
    empty: "Biribiara nni hɔ a ɛretwɛn.",
    notSent: "Wɔnsomaa no da",
    fromLine: (account: string) => `Firi: ${account}`,
    review: "Hwɛ na soma",
    waitForConnection: "Ɛhia intanɛt",
    remove: "Pepa eyi",
    offlineBanner: "Intanɛt nni hɔ. Biribiara rentumi nkɔ kosi sɛ intanɛt bɛba.",
    prepare: "Siesie",
    backOnline: (n: number) => (n === 1 ? "Intanɛt aba. Sika 1 retwɛn sɛ wobɛsoma." : `Intanɛt aba. Sika ${n} retwɛn sɛ wobɛsoma.`),
    reviewShort: "Hwɛ",
    homeRow: (n: number) => (n === 1 ? "Sika 1 a wobɛsoma akyiri yi" : `Sika ${n} a wobɛsoma akyiri yi`),
    errors: {
      phone_invalid: "Fa Ghana fon nɔma, te sɛ 055 123 4567.",
      amount_invalid: "Fa sika dodoɔ wɔ sidi mu, te sɛ 20 anaa 45.50.",
      note_too_long: "Ma nsɛm no nnboro nkyerɛwdeɛ 140.",
      too_many: "Wowɔ sika 20 a ɛretwɛn. Soma anaa pepa bi kane.",
    },
  },
  simple: {
    speak: "Kasa kyerɛ ɔboafoɔ no",
    speakHint: "Ka deɛ wopɛ: soma sika, hwɛ wo sika, tua bill",
    bills: "Tua bill anaa tɔ airtime",
    billsHint: "Anyinam ahoɔden, nsuo, TV, airtime ne data",
    cash: "Sika ne agent",
    cashHint: "Yi sika anaa fa sika to mu",
    switchBack: "Ɔkwan a ɛyɛ mmerɛ no abue. Sesa wɔ Profile mu.",
  },
  profile: {
    title: "Wo ho",
    demo: "Nhwɛsoɔ: ɛwɔ saa fon yi so nko ara",
    signedInAs: "Woahyɛ mu sɛ",
    notSignedIn: "Wonkyerɛw wo din wɔ fon yi so",
    mode: { individual: "Wo ankasa", business: "Adwuma", agent: "Agent" },
    sections: { preferences: "Deɛ wopɛ", accessibility: "Ɛnyɛ den sɛ wode bɛdi dwuma", accounts: "Akawnt", voice: "Nne", privacy: "Kokoam ne ahobammɔ", modeTitle: "Kwan" },
    language: "Kasa",
    theme: "Sɛdeɛ ɛte",
    light: "Hann",
    dark: "Sum",
    manageAccounts: "Hwɛ akawnt so",
    defaultAccount: "Akawnt a ɛdi kan",
    noDefault: "Biribiara: mebisa wo daa",
    voiceConsent: "Fa microphone no di dwuma",
    voiceConsentOn: "Ɛso: deɛ woka bɛyɛ nkyerɛwee wɔ wo browser mu; yɛnkora nne no",
    voiceConsentOff: "Ɛdum: yɛbɛbisa wo ansa na yɛde microphone no adi dwuma",
    spokenReplies: "Kenkan mmuaeɛ no dennen",
    tapSounds: "Mia nne",
    talkOver: "Kasa bere a ɔrekasa",
    talkOverHelp: "Sɛ morebɔ nkɔmmɔ a, fi ase kasa na ɛbɛgyae kasa atie wo. Dum no sɛ wo fon te ne nne ankasa.",
    nameLabel: "Din a boafoɔ no de frɛ wo",
    namePlaceholder: "Wo din",
    nameSave: "Kora",
    nameSaved: "Yɛakora.",
    nameInvalid: "Yɛ sɛ fa nkyerɛwdeɛ nko ara (kosi 40).",
    tapSoundsHelp: "Nne kakra ne wosow kakra berɛ a wobɛmia button. Android app no mu de, ɛdi wo fon touch nne ne vibration settings akyi.",
    spokenRepliesHelp: "Ghana nne a ɛyɛ nokware sɛ server no abue so a (Abena AI ma Borɔfo ne Twi, Khaya AI ma Twi), anyɛ saa a fon yi ankasa nne. Sɛ sika no ahinta a, yɛnkenkan.",
    contacts: "Hwehwɛ din wɔ me contacts mu",
    contactsHelp: "Ɛdum: fon nɔma ne wɔn a woakora wɔn nko ara na ɛyɛ adwuma. Yɛmmfa contacts din mma AI no da.",
    recipients: "Wɔn a woakora wɔn ne wɔn a woatua wɔn nnansa yi",
    recipientsHelp: "Din foforɔ te sɛ “Maame”, wɔn a wopɛ wɔn paa, wɔn a woatua wɔn nnansa yi",
    hideBalances: "Fa sika no sie",
    textSize: "Nkyerɛwdeɛ kɛseɛ",
    textSizes: { standard: "Daa deɛ", large: "Kɛseɛ", larger: "Kɛseɛ yie" },
    textSizeHelp: "Ɛma nkyerɛwdeɛ ne nsɔweɛ yɛ akɛseɛ wɔ app no nyinaa mu.",
    simpleMode: "Ɔkwan a ɛyɛ mmerɛ",
    simpleModeHelp: "Nneɛma kakraa bi wɔ Fie, na nsɔweɛ yɛ akɛseɛ. Biribiara da so yɛ adwuma, na wobɛtumi asan aba ha.",
    lowData: "Kora data",
    lowDataHelp: "Ɛde data kakraa bi di dwuma: wo fon no ankasa nkyerɛwee, yɛhwɛ nkra nnɔnhwerew 5 biara mu, na yɛsan de sika ne abakɔsɛm a yɛnyaa no nnɔnhwerew kakraa bi mu di dwuma. Yɛhwɛ sika soma biara foforɔ bere biara.",
    pinNote: "App yi mmisa wo PIN, password anaa code da. Wopene ka so wɔ wo provider ankasa prompt so.",
    pilotFree: "Ɛyɛ kwa wɔ sɔhwɛ yi mu. Yɛbɛka akyerɛ wo ansa na biribi agye sika. Wo provider ka a ɔgye da so wɔ hɔ.",
    privacySummary: "Deɛ yɛkora: wo nhyehyɛeɛ ne ka a wotua wɔ ha (mfe 5, sɛdeɛ mmara ka). Yɛpepa nkra wɔ asram 12 akyi. Nɔma nyinaa tena wo provider nkyɛn.",
    switchToAgent: "Kɔ agent kwan so",
    switchToPersonal: "Kɔ wo ankasa kwan so",
    switchToBusiness: "Kɔ Adwuma kwan so",
    devices: "Wo nnwinnade",
    thisDevice: "Saa fon yi",
    lastSeen: (when: string) => `Wode dii dwuma ${when}`,
    signOutDevice: "Fi mu",
    devicesLocal: "Wobɛhu wo nnwinnade sɛ wohyɛ mu wɔ dev API server so a.",
    signOut: "Fi mu",
    signOutHelp: "Wobɛsan akɔ ahyɛaseɛ. Yɛbɛkora wo nhyehyɛeɛ wɔ fon yi so.",
    about: {
      title: "Yɛn ho asɛm",
      madeBy: "IntegraFlow Systems Group na wɔyɛɛ yi wɔ Ghana.",
      official: "App ankasa no firi yɛn download krataafa so nko ara. Yɛmmisa wo PIN da.",
      contact: "Kasa kyerɛ yɛn wɔ Snapchat so: @integraflow",
      friendTitle: "Firi yɛn kuo mu: HerSpace",
      friend: "HerSpace ma nkurɔfoɔ hunu cervical cancer ho nsɛm na ɛboa mmaa ma wɔnya afotuo. Ne farefoɔ a ɔka yɛn kuo ho na ɔmaa yɛyɛɛ app yi. Yɛda wo ase.",
      friendVisit: "Kɔ HerSpace website so",
    },
    deleteData: "Yi me nsɛm firi fon yi so",
    deleteConfirm: "Yi wo profile, wo mpenedeɛ ne akawnt din firi fon yi so? Worentumi nsan nnya. (Ka a woatua dada tena wo provider nkyɛn.)",
    deleteYes: "Aane, yi",
    closeAccount: "To me akawnt mu",
    closeAccountHelp: "Ɛde wo akawnt wɔ yɛn nkyɛn ba awieɛ. Wo mobile money ne bank akawnt tena wo provider nkyɛn.",
    closeTitle: "Wopɛ sɛ wo to wo akawnt mu?",
    closePoints: [
      "Yɛbɛyi wo afiri fon biara so, na sika a ɛkɔ ne ho ankasa begyae.",
      "Yɛbɛtetew akawnt a wode abɔ mu no. Wo sika tena wo provider nkyɛn.",
      "Yɛpepa nkra, bills a woakora ne nkaeɛ seesei ara.",
      "Mmara ka sɛ yɛnkora sika soma ne wo ho nsɛm mfe 5, ansa na yɛapepa.",
      "Worentumi nsan nnya. Sɛ wode wo nɔma san hyɛ mu a, ɛyɛ akawnt foforɔ a hwee nni mu.",
    ],
    closeUnderstand: "Mate aseɛ sɛ merentumi nsan nnya",
    closeYes: "To me akawnt mu",
    closeBusy: "Yɛretoto mu…",
    closeInProgress: "Sika soma bi da so rekɔ. Twɛn ma ɛnwie, na san bɔ mmɔden.",
    closeFailed: "Yɛantumi anto wo akawnt mu. Hwɛ wo intanɛt na san bɔ mmɔden.",
    cancel: "Gyae",
    on: "Ɛso",
    off: "Ɛdum",
  },
  bills: {
    title: "Tua ka",
    demo: "Nhwɛsoɔ nko: mita nɔma, kasitoma ne sika no nyɛ nokware, na yɛntua hwee ankasa.",
    saved: "Deɛ woakora so",
    all: "Wɔn a wɔgye ka nyinaa",
    categories: { electricity: "Kanea", water: "Nsuo", tv: "TV", internet: "Intanɛt", airtime: "Airtime", data: "Data", merchant: "Adetɔnbea" },
    qr: {
      fromCode: "Efi adetɔnfoɔ no code mu. Wontumi nsesa adetɔnfoɔ no ne reference no wɔ ha; sɛ wopɛ sɛ wotua obi foforɔ a, san kɔ na scan ne code.",
      nameDiffers: (code: string, registered: string) => `Code no ka "${code}", nanso ɛtua "${registered}". Tua sɛ ɛyɛ adetɔnbea a ɛwɔ w'anim no nkoaa. Wɔsesa QR stickers de daadaa nnipa.`,
      amountFixed: "Adetɔnfoɔ no code na ɛde sika dodoɔ yi aba. Sɛ ɛnteɛ a, bisa adetɔnfoɔ no code foforɔ.",
    },
    remove: (name: string) => `Yi ${name} firi mu`,
    reminder: {
      set: (name: string) => `Nkaeɛ ma ${name}`,
      title: "Ka ho nkaeɛ",
      intro: "Mede nkaeɛ bɛhyɛ Nkra mu ansa na ka yi da aduru bosome biara. Ɛkae wo kɛkɛ: sɛ wobɛtua a, wo ara na wobɛsi so dua na wo provider apene so.",
      dueDay: "Da a ɛsɛ sɛ wotua (bosome biara)",
      before: "Kae me",
      beforeOption: (n: number) => (n === 0 ? "Da no ankasa" : `Nna ${n} ansa`),
      save: "Kora nkaeɛ",
      off: "Dum",
      cancel: "Gyae",
      summary: (day: number, before: number, next: string) => `Nkaeɛ: ${before === 0 ? "da no ankasa" : `nna ${before} ansa`} da ${day} · deɛ ɛdi so ${next}`,
    },
    referenceLabel: (label: string) => `Kyerɛw ${label} no`,
    tryDemo: (ref: string) => `Fa nhwɛsoɔ nɔma ${ref}`,
    check: "Hwɛ",
    onRecord: "Din a ɛwɔ wɔn nkrataa so",
    due: "Ka a ɛsɛ sɛ wotua",
    payDue: "Tua ka no nyinaa",
    amount: "Sika dodoɔ (GH₵)",
    limits: (min: string, max: string) => `Firi ${min} kɔsi ${max}`,
    bundle: "Yi bundle",
    bundleRow: "Bundle",
    fromRequest: "Yeinom ne deɛ wobisaeɛ no hyia.",
    showAll: "Kyerɛ wɔn nyinaa",
    from: "Tua firi",
    findCheapest: "Hwehwɛ akawnt a ne ka sua koraa",
    cheapestAsked: "Wobisaa akawnt a ne ka sua koraa: mɛhwɛ ne nyinaa ansa na woakɔ so.",
    cheapestPicked: "Yɛapaw akawnt a ne ka sua koraa a ebetumi atua. Wobɛtumi apaw foforɔ.",
    compareFirst: "Kyerɛw sika dodoɔ no kane, na afei hwɛ.",
    continue: "Kɔ so",
    confirmTitle: "Hwɛ ansa na woatua",
    biller: "Deɛ ɔgye ka no",
    reference: "Nɔma",
    customer: "Kasitoma",
    fee: "Ka a wɔgye",
    total: "Ne nyinaa",
    confirm: "Si so dua na tua",
    change: "San kɔ na sesa",
    approveTitle: "Pene so wɔ wo provider no prompt so",
    approveHelp: "Wo provider bɛbisa wo sɛ wopene so. App yi mmisa wo PIN da.",
    approved: "Mapene so",
    demoControls: "Nhwɛsoɔ nko: ɛsi provider prompt no ananmu",
    simulateApprove: "Pene so wɔ provider prompt so",
    simulateDecline: "Mpene",
    doneTitle: "Deɛ ɛbaeɛ",
    token: "Wo kanea token",
    tokenDemo: "NHWƐSOƆ token: ɛnyɛ token ankasa. Deɛ ɛyɛ nokware firi biller no.",
    saveBiller: "Kora biller yi so",
    savedNow: "Yɛakora so. Ɛbɛda soro berɛ a ɛdi hɔ.",
    payAnother: "Tua ka foforɔ",
    backHome: "San kɔ Fie",
  },
  recipients: {
    title: "Nnipa a wotua wɔn",
    intro: "Nnipa a wotua wɔn sika. Ɛwɔ fon yi so nko ara, na yɛhwɛ wɔn wɔ provider no nkyɛn berɛ biara a wobɛtua.",
    saved: "Wɔn a woakora wɔn ne wɔn a wopɛ wɔn paa",
    noneSaved: "Wonkoraa obiara ɛ. Kora obi berɛ a woatua no awie, anaa fa nɔma ka ho wɔ aseɛ ha.",
    banks: "Bank akawnt",
    noBanks: "Wonkoraa bank akawnt biara ɛ. Sɛ wode sika kɔ bank akawnt mu na ɛkɔ yie a, wobɛtumi akora no wɔ ha na woato no din, te sɛ “Rent”.",
    recent: "Wɔn a woatua wɔn nnansa yi",
    clearRecent: "Pepa wɔn a woatua wɔn nnansa yi",
    save: "Kora",
    saveNamed: (name: string) => `Kora ${name}`,
    rename: "Sesa din",
    remove: "Yi firi mu",
    keep: "Gyae no hɔ",
    removeConfirm: (name: string) => `Yi ${name} firi mu?`,
    removed: (name: string) => `Yɛayi ${name} afiri mu.`,
    renamed: "Yɛakora so.",
    added: (name: string) => `Yɛakora ${name}.`,
    favourite: (name: string) => `Fa ${name} ka wɔn a wopɛ wɔn paa ho`,
    unfavourite: (name: string) => `Yi ${name} firi wɔn a wopɛ wɔn paa mu`,
    add: "Fa nɔma ka ho",
    number: "Fon nɔma",
    numberHelp: "Yɛbɛbisa provider no din a wɔde kyerɛw nɔma no kane.",
    tryDemo: (n: string) => `Fa nhwɛsoɔ nɔma ${n}`,
    check: "Hwɛ nɔma no",
    badNumber: "Ɛnte sɛ Ghana fon nɔma.",
    notFound: "Provider no nni din biara ma saa nɔma yi.",
    registered: (name: string, masked: string, network: string) => `Ɛyɛ ${name} dea · ${masked} · ${network}`,
    nickname: "Din foforɔ (sɛ wopɛ a)",
    nicknameHint: "sɛ: Maame, Fiewura",
    markFavourite: "Mepɛ no paa",
    saveRecipient: "Kora no",
    errors: { nickname_taken: "Obi foforɔ wɔ saa din no dada.", already_saved: "Woakora saa nɔma yi dada.", nickname_too_long: "Fa din tiawa (nkyerɛwdeɛ 30 anaa nea ɛnnɔɔso)." },
    offer: (name: string) => `Kora ${name} ma berɛ a ɛdi hɔ?`,
    offerSaved: (name: string) => `Yɛakora ${name}. Berɛ a ɛdi hɔ ka ne din anaa ne din foforɔ no ara.`,
    mismatch: (expected: string, registered: string) => `Provider no se nɔma yi yɛ ${registered} dea, ɛnyɛ ${expected}. Si so dua sɛ ɛyɛ nokware nko ara a.`,
  },
  activity: {
    title: "Nea woayɛ",
    demo: "Nhwɛsoɔ nsɛm. Sesa \"Data comes from\" kɔ dev API server so na hwɛ sika a woasoma ankasa.",
    live: "Sika a woasoma wɔ app yi so",
    empty: "Woansoma sika biara ɛnnɛ. Sika a wode boafoɔ no soma bɛba ha.",
    checking: "Yɛrehwɛ sika a na ɛrekɔ so…",
    filters: { all: "Ne nyinaa", pending: "Ɛrekɔ so", failed: "Ɛanwie" },
    recovery: (finished: number, waiting: number, unreachable: number) =>
      [
        finished > 0 ? `Sika ${finished} wiee berɛ a app no too mu.` : "",
        waiting > 0 ? `Sika ${waiting} da so retwɛn network no. Yɛansoma bio.` : "",
        unreachable > 0 ? `Yɛantumi ankɔ provider no nkyɛn mma sika ${unreachable}. Bɛyɛ bio akyire yi.` : "",
      ]
        .filter(Boolean)
        .join(" "),
    detailTitle: "Sika soma no ho nsɛm",
    amount: "Sika dodoɔ",
    fee: "Ka",
    total: "Ne nyinaa",
    to: "Kɔ",
    network: "Network",
    number: "Fon nɔma",
    bank: "Bank",
    accountNumber: "Account nɔma",
    from: "Firi",
    reference: "Provider nɔma",
    started: "Ɛhyɛɛ aseɛ",
    status: "Tebea",
    timeline: "Deɛ ɛsii",
    checkStatus: "Bisa provider no tebea",
    stillWaiting: "Ɛda so retwɛn network no. Yɛrensoma bio; yɛbɛhwɛ bio sɛ wobue app no a.",
    unknownHelp: "Provider no nkaa deɛ ɛbaeɛ nkyerɛɛ yɛn. Nsoma bio: sɛ ɛdi kan no kɔɔ a, wobɛtua mprenu.",
    rule: "Mmara",
    approve: {
      title: "Ɛretwɛn wo",
      body: "Wo mmara na ayɛ sika soma yi krado. Biribiara renkɔ kosi sɛ wobɛsi so dua wɔ ha na woapene so wɔ wo provider ankasa prompt so.",
      confirm: "Si so dua na fa prompt no bra",
      prompt: "Fa prompt no bra bio",
      phoneTitle: "Wɔ wo fon so",
      approved: "Mapene so",
      notYet: "Wompenee so wɔ wo fon so nnya. Pene prompt no so, na mia bio.",
      cancel: "Mma ɛnkɔ",
      requoted: "Yɛsan hwɛɛ ka no bio efisɛ bere kakra atwam. Hwɛ sika no ne ka no, na si so dua bio.",
      pin: "App yi mmisa wo PIN da. Hyɛ no wɔ wo provider ankasa prompt so nko ara.",
    },
    notFound: "Yɛnhu sika soma yi.",
  },
  accounts: {
    title: "Wo akawnt ahodoɔ",
    manage: "Hwɛ so",
    back: "San w'akyi",
    demo: "Nhwɛsoɔ akawnt: wopene so wɔ provider nhwɛsoɔ prompt so",
    noneYetLive: "Wonnya nkaa wallet biara ho. Ka wo MoMo wallet ho kwa wɔ Money tab no so; fa wo MoMo menu soma sika firi chat no mu.",
    status: { connected: "Ɛkɔ so", expired: "Ne berɛ asa", revoked: "Woayi afiri ho" },
    defaultBadge: "Deɛ ɛdi kan",
    defaultHelp: "Sɛ woanka akawnt a, sika no firi deɛ ɛdi kan no mu. Sɛ biribiara nni hɔ a, mebisa wo daa.",
    makeDefault: "Fa yɛ deɛ ɛdi kan",
    rename: "Sesa din",
    renameLabel: (provider: string) => `Din a wode bɛfrɛ ${provider} akawnt yi`,
    renamePlaceholder: "sɛ: Adidi sika",
    clearName: "Fa provider no din",
    save: "Kora",
    cancel: "Gyae",
    reconnect: "San ka bom",
    disconnect: "Yi firi ho",
    disconnectConfirm: (name: string) =>
      `Yi ${name} firi ho? Worentumi mfa ho ntua ka anaa nhwɛ ne sika. Mmara a ɛde di dwuma no bɛgyae kakra. Ka a watua dada no bɛtena wo abakɔsɛm mu.`,
    disconnectYes: "Aane, yi firi ho",
    expiredHelp: "Wo provider no akwanya no aba awieɛ. San ka bom na wode adi dwuma bio.",
    add: "Fa akawnt foforɔ ka ho",
    noneYet: "Wonni akawnt biara seesei. Mia ha na fa wo Mobile Money anaa bank akawnt ka ho.",
    addTitle: "Fa akawnt ka ho",
    chooseProvider: "Provider",
    numberLabel: (kind: "mobile_money" | "bank") => (kind === "bank" ? "Bank akawnt nɔma" : "Mobile Money nɔma"),
    numberHint: "Wo provider bɛbisa wo sɛ wopene so. Yɛrenbisa wo PIN da.",
    demoNumber: (number: string) => `Nhwɛsoɔ nɔma: ${number}`,
    continue: "Toa so",
    waitingTitle: "Pene so wɔ wo provider prompt so",
    waitingBody: (provider: string, masked: string) => `${provider} rebisa wo sɛ wopene so sɛ wɔnka ${masked} mmom. Pene so wɔ ${provider} app anaa USSD so, na san bra.`,
    approvedTitle: "Wɔapene so",
    approvedBody: (provider: string) => `${provider} aka sɛ akawnt yi yɛ wo dea.`,
    checkedTitle: "Yɛahu nɔma no",
    checkedBody: (provider: string) =>
      `${provider} wɔ akawnt a ɛkɔ so ma nɔma yi. Ɛbɛbisa fon yi sɛ ɛpene sika biara a wobɛtua so, enti akawnt no wura nko na ɔbɛtumi atua.`,
    nicknameOptional: "Fa wo ara din ma no (ɛho nhia)",
    finish: "Ka akawnt no bom",
    checkAgain: "Mapene so",
    declinedTitle: "Wɔampene so",
    declinedBody: "Provider no se wɔampene so. Biribiara anka ho.",
    close: "To mu",
    notice: {
      added: (name: string) => `Wɔaka ${name} abom.`,
      reconnected: (name: string) => `Wɔasan aka ${name} abom.`,
      disconnected: (name: string, rules: number) => `Woayi ${name} afiri ho.${rules > 0 ? ` Mmara ${rules} agyae kakra.` : ""}`,
      renamed: (name: string) => `Yɛakora. Ne din seesei ne ${name}.`,
      default: (name: string) => `Sika bɛfiri ${name} mu gye sɛ woka foforɔ.`,
    },
  },
  onboarding: {
    demo: "Nhwɛsoɔ: SMS ankasa biara nni hɔ, akawnt ankasa biara nni hɔ",
    step: (n: number, of: number) => `Anammɔn ${n} wɔ ${of} mu`,
    back: "San w'akyi",
    next: "Toa so",
    welcomeTitle: "Wo sika ho boafoɔ",
    welcomeBody: "Soma sika, hwɛ wo sika dodoɔ, na yɛ mmara wɔ wo Mobile Money ne bank akawnt so, wɔ kasa anaa nkyerɛwee mu, Borɔfo anaa Twi.",
    welcomeBodyLive: "Fa wo nne anaa nkyerɛwee soma sika na hwɛ wo Mobile Money so, wɔ Borɔfo anaa Twi mu.",
    welcomePoints: [
      "Wo ara na wosi so dua ansa na sika atu.",
      "Wo PIN tena wo provider nkyɛn. Yɛmmisa da.",
      "Wo sika tena wo bank anaa wallet mu.",
    ],
    start: "Fi aseɛ",
    readToMe: "Kenkan ma me",
    readToMeHelp: "Yɛbɛkenkan anammɔn biara den. Yɛrenkenkan wo sign-in code den da.",
    listen: "Tie",
    stopListening: "Gyae",
    cantSpeak: "Fon yi nni nne a ɛka kasa yi, enti yɛrentumi nkenkan anammɔn no den. Abusuani anaa agent betumi aboa wo.",
    lookTitle: "Ɛdeɛn na wopɛ sɛ app no te?",
    looks: {
      simple: ["Mmerɛ", "Button akɛseɛ nko ara: kasa, tua bill, gye sika."],
      full: ["Ne nyinaa", "Biribiara wɔ fie krataa no so."],
    } as Record<"simple" | "full", [string, string]>,
    lookLater: "Wobɛtumi asesa wɔ Wo ho mu akyiri yi.",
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
    codeShown: (code: string) => `Yɛmfaa SMS nhyɛɛ mu nnya, enti wo code ni: ${code}.`,
    codeShownBody: "Hyɛ code a ɛwɔ nɔma 6 no wɔ ase ha.",
    notInvited: "Nɔma yi nni wɔn a yɛato wɔn nsa frɛ wɔn no mu. Ka kyerɛ kuo no na wɔmfa nka ho.",
    smsFailed: "Yɛantumi ansoma code no seesei. Yɛsrɛ wo, san bɔ mmɔden wɔ simma baako mu.",
    codeNote: "Code yi de wo kɔ app yi mu nko ara. Ɛnyɛ wo Mobile Money PIN anaa bank code da.",
    codeLabel: "Code a ɛwɔ nɔma 6",
    codeWrong: "Code no nteɛ. Hwɛ na san yɛ bio.",
    codeExpired: "Code no atwam. Soma foforɔ.",
    codeLocked: "Woayɛ no mpɛn bebree. Soma code foforɔ.",
    resend: "Soma code foforɔ",
    verify: "Hwɛ mu",
    modeTitle: "Ɛdeɛn na wode app no bɛyɛ?",
    nameTitle: "Ɛdeɛn na menfrɛ wo?",
    nameHelp: "Wo din anaa wo din a wɔde frɛ wo, na mede akyia wo. Ɛnhia sɛ wode ma, na wobɛtumi asesa wɔ Profile mu.",
    namePlaceholder: "sɛ nhwɛsoɔ: Ama",
    nameInvalid: "Yɛ sɛ fa nkyerɛwdeɛ nko ara (kosi 40).",
    modes: {
      individual: ["Wo ankasa", "Soma, gye, na hwɛ wo ankasa sika so."],
      agent: ["Mobile Money agent", "Cash-in, cash-out, float ne akontaabu."],
      business: ["Adwuma", "Kyerɛw nea wotɔn ne ka, na hwɛ sika a ɛbaa mu ne nea ɛfirii mu."],
    } as Record<"individual" | "agent" | "business", [string, string]>,
    privacyTitle: "Kokoam nsɛm ne mmara",
    privacyPoints: [
      "Yɛde wo nsɛm yɛ adwuma no nko ara.",
      "Yɛpepa sign-in code wɔ da koro akyi, fon a woafiri mu wɔ nna 90 akyi, na nkra wɔ asram 12 akyi. Mmara ka sɛ yɛnkora sika soma ne wo ho nsɛm mfe 5.",
      "Yɛnkora nne so. Wo asɛm no nkyerɛwee nko ara na yɛde di dwuma.",
      "Wɔ sɔhwɛ yi mu, yɛkan app no fã a wobue, na yɛahu deɛ ɛho wɔ mfasoɔ. Nkontaabu nko ara: ɛnyɛ sika dodoɔ, din anaa nsɛm. Yɛpepa wɔ asram 12 akyi.",
      "Yɛmfa wo contacts nkɔ baabiara. Yɛhwehwɛ din wɔ wo fon so.",
      "Wopene sika soma so wɔ wo provider ankasa screen so, ɛnyɛ app yi mu da.",
    ],
    privacyDraft: "Ɛsɛ sɛ mmaranimfoɔ boa ma yɛkyerɛw kokoam nsɛm ne mmara no nyinaa. Yei yɛ tiawa ma nhwɛsoɔ no.",
    privacyDraftLive: "Yei yɛ tiawa. Mmaranimfoɔ reboa yɛn akyerɛw kokoam nsɛm ne mmara no nyinaa ansa na yɛafiri ase.",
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
    lookSimpleLive: ["Mmerɛ", "Button akɛseɛ nko ara: kasa na soma sika."] as [string, string],
    doneBodyLive: "Ka anaa kyerɛw deɛ wopɛ, sɛ “Fa sidi 20 kɔma 024 123 4567”. Mɛsiesie na mabue wo MTN MoMo menu. Wo PIN kɔ MTN screen no so nko ara.",
    open: "Bue app no",
    restart: "Fi onboarding no ase bio",
  },
  language: "Kasa",
  loading: "Yɛrehwehwɛ akawnt…",
  balancesOffline: "Intanɛt nni hɔ, enti yɛntumi nhwɛ wo sika. Ɛbɛba sɛ intanɛt san ba a.",
  balancesFailed: "Yɛntumi nnya wo sika seesei. San hwɛ nkyɛ.",
  lowData: {
    reused: "Yɛrekora data: eyi fi nnɔnhwerew kakraa bi a atwam.",
    refresh: "Hwɛ seesei",
    refreshBalances: "Hwɛ sika no foforɔ",
  },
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
    ask: {
      label: "Bisa anaa ka deɛ wopɛ",
      placeholder: "Sɛ nhwɛsoɔ: MTN float sɛn na mewɔ?",
      send: "Soma",
      listen: "Kasa",
      listening: "Meretie…",
      examples: ["MTN float sɛn na mewɔ?", "Ɛnnɛ manya sɛn?", "De sika gu 024 412 3456 mu: cedis 500", "Sɛ me Telecel float ka cedis 500 a, bɔ me amanneɛ"],
      textOnly: "Kokoam mode: yɛkyerɛ mmuaeɛ no, yɛnka no den.",
      float: (network: string, amount: string) => `Wo ${network} float yɛ ${amount}.`,
      floatAll: (lines: string, total: string) => `Float: ${lines}. Ne nyinaa ${total}.`,
      earnings: (amount: string, count: number) =>
        count === 0 ? "Ɛnnɛ, dwumadie biara nnya nsii so dua, enti commission nni hɔ nnya." : `Ɛnnɛ wonyaa commission ${amount} fi dwumadie ${count} a wɔasi so dua mu.`,
      reconcile: "Kan sika a ɛwɔ wo drɔa mu na kyerɛw. Mede bɛtoto wo nkrataa ne deɛ networks no ka ho.",
      deposit: "deposit",
      withdrawal: "withdrawal",
      cashReady: (what: string, amount: string | null, who: string | null, network: string | null, guessed: boolean) =>
        `Mahyɛ ${what}${amount ? ` ${amount}` : ""}${who ? ` ma ${who}` : ""}${network ? ` wɔ ${network} so` : ""} mu.${guessed ? " Network no yɛ nsusuiɛ fi nɔma no mu: bisa customer no." : ""} Hwɛ mu na kyerɛw; ɛbɛtena hɔ kosi sɛ network no bɛsi so dua.`,
      alertMissing: "Ka network no ne sika dodoɔ no, sɛ nhwɛsoɔ “Alert me when my Telecel float reaches 500 cedis”.",
      alertSet: (network: string, amount: string) => `Ayɛ. Mɛbɔ wo kɔkɔ bere a wo ${network} float bɛdu ${amount} anaa ase.`,
      failed: "Ɛanyɛ yie. Yɛsrɛ wo, sɔ bio.",
      help: "Metumi aka wo float anaa ɛnnɛ commission, afi deposit anaa withdrawal ase, ayɛ reconciliation, anaa de float kɔkɔbɔ asi hɔ. Sɔ nhwɛsoɔ no baako.",
    },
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
      networkGuessed: "Yɛsusuu firi nɔma no mu. Nɔma tumi tu kɔ network foforɔ so, enti bisa customer no.",
      fromCommand: "Yɛde deɛ woka no ahyɛ mu. Hwɛ biribiara yie ansa na wakyerɛw.",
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
  insights: {
    title: "Nhwehwɛmu",
    homeTitle: "Baabi a wo sika kɔeɛ",
    homeBody: "Deɛ wosɛe wɔ nneɛma ahodoɔ so, sika a wotua daa ne biribi a ɛnyɛ sɛdeɛ ɛteɛ, firi wo ankasa nkrataa mu.",
    back: "San w'akyi",
    periodsLabel: "Berɛ",
    periods: { week: "Nnawɔtwe yi", month: "Bosome yi", last_month: "Bosome a atwam" },
    moneyIn: "Sika a ɛbaeɛ",
    moneyOut: "Sika a ɛkɔeɛ",
    fees: "Ka a wotuaeɛ",
    moved: "Sika a wode firii w'akawnt baako kɔɔ foforɔ mu",
    movedNote: "Yɛmfa nka sika a wosɛeɛ ho.",
    count: (n: number) => (n === 1 ? "Tua baako" : `Tua ${n}`),
    vsBefore: (text: string) => `${text} sɛ wode toto berɛ a atwam ho a`,
    up: (amount: string) => `Ɛkɔ soro ${amount}`,
    down: (amount: string) => `Ɛtɔ fam ${amount}`,
    same: "Ɛyɛ pɛ",
    spendingTitle: "Deɛ wosɛeɛ wɔ nneɛma ahodoɔ so",
    spendingEmpty: "Wonsɛe hwee wɔ saa berɛ yi mu.",
    incomeTitle: "Sika a ɛbaeɛ wɔ nneɛma ahodoɔ so",
    peopleTitle: "Wɔn a wotuaa wɔn sika pii",
    recurringTitle: "Sika a wotua daa",
    recurringLine: (amount: string, day: number, months: number) => `Bɛyɛ ${amount} bosome no da ${day} so · yɛhunuu no bosome ${months}`,
    unusualTitle: "Ɛnyɛ sɛdeɛ wo yɛ no",
    unusualNote: "Yɛde atoto wo ankasa nkrataa ho. Hwɛ mu; ɛnkyerɛ sɛ biribi nni nhyehyɛeɛ mu.",
    largePayment: (who: string, amount: string, typical: string) => `${who}: ${amount}. Daa wotua bɛyɛ ${typical} ma saa adeɛ yi.`,
    categoryUp: (category: string, amount: string, previous: string) => `${category}: ${amount}, ɛkɔɔ soro firi ${previous} wɔ berɛ a atwam no mu.`,
    someone: "Tua bi",
    gapsTitle: "Deɛ ebia saa nɔma yi nni mu",
    gaps: {
      no_records: "Biribiara nni hɔ wɔ saa berɛ yi mu.",
      pending: (n: number, amount: string) => (n === 1 ? `Tua baako a ɛyɛ ${amount} da so rekɔ so, enti yɛmfaa nkaa ho.` : `Tua ${n} (${amount}) da so rekɔ so, enti yɛmfaa nkaa ho.`),
      failed: (n: number) => (n === 1 ? "Tua baako a anyɛ yie nni mu." : `Tua ${n} a anyɛ yie nni mu.`),
      starts_after: (day: string) => `Wo nkrataa fi ase ${day}, enti saa berɛ yi nnyɛ mũ.`,
      no_previous: "Biribiara nni berɛ a atwam no mu a yɛde bɛtoto ho.",
      demo: "DEMO abakɔsɛm wɔ mu, ɛnyɛ tua ankasa.",
    },
    scope: "Tua a wode app yi yɛeɛ ne sika a w'akawnt kaa sɛ ɛbaeɛ nko ara. Yɛnhunu sika a wode wo nsa sɛeɛ ne akawnt foforɔ.",
    paymentsTitle: "Tua a ɛwɔ saa berɛ yi mu",
    changeCategory: (who: string) => `Sesa ${who} kuo`,
    categoryLabel: "Kuo",
    corrected: "Wo na wosesaa yi",
    undo: "Fa kuo a yɛkamfoo no",
    pending: "Ɛrekɔ so",
    failed: "Anyɛ yie",
    demo: "DEMO",
    close: "To mu",
    save: "Kora",
    ask: {
      label: "Bisa wo sika ho asɛm",
      placeholder: "s.ɛ. Sika sɛn na mede maa me maame bosome a atwam?",
      send: "Bisa",
      listen: "Ka wo asɛmmisa",
      listening: "Meretie…",
      examples: ["Sika sɛn na mede maa me maame bosome a atwam?", "Bosome yi mesɛe sika sɛn wɔ akwantu so?", "Biribi a ɛyɛ nwanwa bi wɔ hɔ?", "Ma me bosome yi nhwehwɛmu"],
      periods: { week: "nnawɔtwe yi", month: "bosome yi de besi nnɛ", last_month: "bosome a atwam" },
      help: "Metumi aka sika a wode maa obi, deɛ wosɛe wɔ biribi so, sika a ɛbaeɛ anaa ka a wotuaeɛ, deɛ ɛnyɛ sɛdeɛ ɛteɛ, sika a wotua daa, anaa nsɛm tiawa. Sɔ nhwɛsoɔ no baako hwɛ.",
      failed: "Mentumi nhunu seesei. Yɛ bio.",
      paidTo: (names: string, when: string, amount: string, count: number) => `${cap(when)} wode ${amount} maa ${names}${count === 1 ? "" : ` (tua ${count})`}.`,
      paidToNone: (who: string, when: string) => `Menhunu tua biara a ɛwieeɛ a ɛkɔɔ “${who}” hɔ ${when}. Tua a wode app yi yɛeɛ ne w'akawnt a wode aka ho nko ara na mehunu.`,
      pendingTo: (count: number, amount: string) => (count === 1 ? `Tua foforɔ a ɛyɛ ${amount} da so rekɔ so.` : `Tua ${count} foforɔ (${amount}) da so rekɔ so.`),
      spent: (when: string, amount: string, count: number, on: string | null) =>
        `${cap(when)} wosɛee ${amount}${on ? ` wɔ ${on} so` : ""} (tua ${count}).${on ? "" : " Yɛmfa sika a wode firii w'akawnt baako kɔɔ foforɔ mu nka ho."}`,
      received: (when: string, amount: string, count: number) => `${cap(when)} ${amount} baeɛ (tua ${count}).`,
      receivedScope: "Ɛyɛ sika a w'akawnt kaa sɛ ɛbaeɛ; yɛnhunu sika a ɛwɔ wo nsam.",
      fees: (when: string, amount: string) => `${cap(when)} wotuaa ${amount} sɛ ka.`,
      unusualNone: (when: string) => `Biribiara nni hɔ a ɛnyɛ sɛdeɛ ɛteɛ ${when}, sɛ yɛde toto wo nkrataa ho a.`,
      unusualSome: (count: number, when: string) => `Nneɛma ${count} nnyɛ sɛdeɛ ɛteɛ ${when}, sɛ yɛde toto wo nkrataa ho a:`,
      recurringNone: "Menhunuu sika a wotua daa biara ɛ. Ɛhia bɛyɛ bosome mmiɛnsa tua a ɛkɔ obi korɔ hɔ.",
      recurring: (lines: string) => `Sika a wotua daa: ${lines}.`,
      recurringLine: (name: string, amount: string) => `${name}, bɛyɛ ${amount} bosome biara`,
      summary: (when: string, moneyIn: string, moneyOut: string, fees: string) => `${cap(when)}: ${moneyIn} baeɛ na ${moneyOut} kɔeɛ, na ka yɛ ${fees}.`,
      topCategory: (category: string, amount: string) => `Deɛ ɛdɔɔso no kɔɔ ${category.toLowerCase()} so: ${amount}.`,
      comparedOut: (amount: string) => `Berɛ a atwam no mu, ${amount} na ɛkɔeɛ.`,
      unusualCount: (count: number) => `Nneɛma ${count} nnyɛ sɛdeɛ ɛteɛ; hwɛ aseɛ hɔ.`,
      statement: (when: string) => `Wo krataa a ɛfa ${when} ho nie. Ɛreba sɛ spreadsheet file.`,
    },
    readAloud: "Kenkan nsɛm tiawa no dendeenden",
    notSpokenTwi: "Yɛkyerɛw mmuaeɛ no wɔ Twi mu nanso yɛnka: yɛnsoaa Twi nne no wɔ server yi so.",
    hiddenNotSpoken: "Woakata sika so, enti yɛkyerɛ mmuaeɛ no, yɛnka.",
    download: "Twe krataa no (CSV)",
    downloadHint: "Tua biara a ɛwɔ saa berɛ yi mu, ne ne kuo, ka ne tebea, ma spreadsheet. Ɛtena wo fon so.",
    statement: {
      headers: ["Da", "Ɛbaeɛ anaa ɛkɔeɛ", "Sika (GHS)", "Ka (GHS)", "Kuo", "Ɛkɔɔ / ɛfiri", "Akawnt", "Tebea", "Nsɛm"] as [string, string, string, string, string, string, string, string, string],
      direction: { in: "Ɛbaeɛ", out: "Ɛkɔeɛ" },
      status: { done: "Awie", pending: "Ɛrekɔ so (yɛmfaa nkaa ho)", failed: "Anyɛ yie (yɛmfaa nkaa ho)" },
      demo: "DEMO",
    },
    categories: {
      people: "Sika a wode maa nnipa",
      food: "Aduane",
      transport: "Akwantuo",
      housing: "Dan ho ka",
      education: "Sukuu ka",
      utilities: "Ka (kanea, nsuo, TV, intanɛt)",
      airtime_data: "Airtime ne data",
      health: "Apɔmuden",
      giving: "Asɔre ne akyɛdeɛ",
      shopping: "Adetɔ",
      business: "Adwuma",
      cash: "Sika a wonyaa firii agent hɔ",
      savings: "W'akawnt ntam",
      income: "Sika a ɛbaeɛ",
      other: "Afoforɔ",
    },
  },
  business: {
    mode: "Adwuma kwan",
    switchToPersonal: "Wo ankasa",
    setupTitle: "Hyehyɛ w'adwuma",
    setupBody: "Fa nneɛma a wotɔn ne ka a wobɔ si nkyɛn fi wo ankasa sika ho. Wo nko ara na wubehu. Adwumayɛfoɔ a wode wɔn bɛka ho no hunu deɛ wɔn ankasa kyerɛw nko ara.",
    nameLabel: "Adwuma no din",
    tradeLabel: "Adwuma ko bɛn (ɛho nhia)",
    tradeHint: "Sɛ nhwɛso: nnuan sotɔɔ, ntadepam, chop bar",
    save: "Kora",
    edit: "Sesa adwuma no din",
    demoLocal: "DEMO nkrataa wɔ saa mfiri yi so nko ara. “Dev API server” de, ɛkora wɔ server no so.",
    demoServer: "Ɛwɔ dev server no so. Sotɔɔ no nkrataa yɛ DEMO.",
    periodsLabel: "Bere",
    periods: { today: "Ɛnnɛ", week: "Nnawɔtwe yi", month: "Bosome yi" },
    sales: "Nneɛma a wotɔn",
    expenses: "Ka",
    net: "Sika a ɛbaa mu yi nea ɛfirii mu",
    netNote: "Efi nea wokyerɛw mu. Ɛnyɛ mfaso.",
    count: (n: number) => `${n} nkrataa`,
    gaps: {
      no_records: "Wonkyerɛw hwee wɔ saa bere yi mu.",
      no_sales: "Wonkyerɛw biribiara a wotɔn wɔ saa bere yi mu.",
      no_expenses: "Wonkyerɛw ka biara, enti ɛrentumi nkyerɛ mfaso. Fa nea wode tɔɔ nneɛma, kar, dan ka ne nea ɛkeka ho ka ho.",
      days: (n: number) => `Nna ${n} a wonkyerɛw hwee. Sɛ na wobue a, ebia nkrataa bi ayera.`,
      cancelled: (n: number) => `Nkrataa ${n} a woatwa mu nka ho.`,
    },
    recordSale: "Kyerɛw nea wotɔn",
    recordExpense: "Kyerɛw ka",
    saleHint: "Sika a ɛbaa mu",
    expenseHint: "Sika a ɛfirii mu",
    spentOn: "Nea wode sika yɛe",
    soldBy: "Nea wotɔn ho ahorow",
    methodsTitle: "Sika, mobile money ne bank",
    methodLine: (inText: string, outText: string) => `ɛbaa mu ${inText} · ɛfirii mu ${outText}`,
    methods: { cash: "Sika", momo: "Mobile money", bank: "Bank" },
    records: "Nkrataa",
    noRecords: "Nkrataa biara nni saa bere yi mu.",
    kind: { sale: "Nea wotɔn", expense: "Ka" },
    categories: {
      goods: "Nneɛma",
      services: "Adwuma a woyɛ maa obi",
      other: "Afoforo",
      stock: "Nneɛma a wotɔ de tɔn",
      transport: "Kar",
      rent: "Dan ka",
      utilities: "Kanea ne nsu",
      wages: "Apaade",
      airtime_data: "Airtime ne data",
      fees: "Ka nketewa",
    },
    cancelled: "Woatwa mu",
    cancelledBecause: (reason: string) => `Woatwa mu: ${reason}`,
    cancel: "Twa mu",
    cancelTitle: "Wopɛ sɛ wotwa saa krataa yi mu?",
    reasonLabel: "Dɛn nti na ɛnyɛ nokware?",
    reasonHint: "Yɛnyi nkrataa mfi hɔ da. Ɛbɛtena wo abakɔsɛm mu sɛ woatwa mu, na yɛremfa nka ho.",
    confirmCancel: "Twa mu",
    keep: "Gyae no hɔ",
    recordedBy: (name: string) => `${name} na ɔkyerɛw`,
    staff: {
      open: "Adwumayɛfoɔ",
      title: "Adwumayɛfoɔ",
      intro: "Fa wɔn a wɔboa wo no ka ho. Wɔde wɔn ankasa fon ne wɔn nɔma ne koodu a wɔde ma no prɛko pɛ na ɛbɛhyɛ mu. Mfa wo fon, wo PIN anaa wo koodu mma obiara da.",
      roles: { clerk: "Tɔnfoɔ" },
      roleHelp: { clerk: "Ɔtumi kyerɛw nneɛma a wɔtɔn ne sika a wɔsɛe, na ɔhunu deɛ ɔno ara kyerɛwee nko ara. Ɔrentumi nhunu nkabom, amanneɛbɔ, invoice, adetɔfoɔ, sika a ɛwɔ akontaa mu anaa nneɛma a wɔyi, na ɔrentumi ntwa krataa biara mu." },
      none: "Wonnyi adwumayɛfoɔ biara.",
      current: "Adwumayɛfoɔ a wɔwɔ hɔ",
      removed: "Wɔayi wɔn",
      removedOn: (day: string) => `Wɔyii no ${day}`,
      addedOn: (day: string) => `Wɔde no kaa ho ${day}`,
      add: "Fa obi ka ho",
      nameLabel: "Din",
      phoneLabel: "Ne fon nɔma",
      phoneHint: "Nɔma a ɔde bɛhyɛ mu, te sɛ 024 123 4567",
      roleLabel: "Dwumadie",
      save: "Fa ka ho",
      remove: (name: string) => `Yi ${name}`,
      removeTitle: (name: string) => `Wopɛ sɛ woyi ${name}?`,
      removeBody: "Ɔrentumi mmfa ho bio ntɛm ara. Nkrataa a ɔkyerɛwee no bɛtena wo abakɔsɛm mu a ne din wɔ so.",
      confirmRemove: "Yi no",
      keep: "Gyae no hɔ",
      close: "To mu",
      localNote: "Ɛwɔ saa fon yi so nko ara, enti obiara ntumi mfa nhyɛ mu. Wode “Dev API server” a, adwumayɛfoɔ de wɔn ankasa nɔma hyɛ mu.",
    },
    clerk: {
      signedInAs: (name: string, role: string) => `Wokyerɛw sɛ ${name} · ${role}`,
      intro: "Kyerɛw biribiara a wɔtɔn ne sika biara a wɔsɛe bere a ɛkɔ so no. Wura no hunu biribiara a wokyerɛw.",
      yours: "Wo nkrataa",
      none: "Wonkyerɛw hwee ɛ.",
      fixHint: "Wofom? Ka kyerɛ wura no na ɔntwa krataa no mu. Yɛnyi nkrataa mfi hɔ da.",
    },
    accounts: {
      title: "Adwuma akontaa",
      none: "Wonnyi akontaa biara nsii hɔ mma adwuma. Yi wallet anaa bank akontaa a sika a wotɔn kɔ mu, na fa adwuma sika si nkyɛn fi wo ankasa sika ho.",
      choose: "Yi adwuma akontaa",
      done: "Wie",
      useFor: (name: string) => `Fa ${name} yɛ adwuma`,
      total: "Adwuma sika wɔ akontaa yi mu",
      unavailable: "Yɛntumi nhu sika a ɛwɔ mu",
      partial: "Yɛantumi ankenkan sika a ɛwɔ akontaa bi mu, enti eyi nyɛ ne nyinaa.",
      sweep: "Fa sika a wotɔn kɔ bank",
      sweepHint: "Ebue mmara a ɛyɛ ne ho adwuma ma wo hyɛ mu: sika dodow a ɛbɛtena wo wallet mu ne nea ɛsen biara a ɛbɛkɔ da biara. Biribiara rentu kosi sɛ wobɛsɔ no ano na woapene wɔ wo provider prompt so.",
      sweepNeeds: "Sɛ wopɛ sɛ wode sika kɔ bank a, si mobile money wallet hɔ ma adwuma na fa bank akontaa bɔ mu.",
      tag: "Adwuma",
    },
    ask: {
      label: "Bisa w'adwuma ho asɛm",
      placeholder: "Sɛ nhwɛso: Nnawɔtwe yi metɔn sɛn?",
      send: "Bisa",
      listen: "Ka w'asɛmmisa",
      listening: "Mretie…",
      examples: ["Nnawɔtwe yi metɔn sɛn?", "Bosome yi mesɛe sika sɛn wɔ akwantu so?", "Hena na ɔde me ka?", "Kyerɛw ka cedis 20 a mede tuaa akwantu"],
      periods: { today: "ɛnnɛ", week: "nnawɔtwe yi", month: "bosome yi", last_month: "bosome a atwam" },
      sales: (period: string, amount: string, count: number) => (count === 0 ? `Wonkyerɛw biribiara a wotɔn ${period}.` : `${cap(period)} wokyerɛw sɛ wotɔn ${amount} (nkrataa ${count}).`),
      expenses: (period: string, amount: string, count: number, on: string | null) =>
        count === 0 ? `Wonkyerɛw ka biara${on ? ` wɔ ${on} ho` : ""} ${period}.` : `${cap(period)} wokyerɛw ka ${amount}${on ? ` wɔ ${on} ho` : ""} (nkrataa ${count}).`,
      net: (period: string, net: string, sales: string, expenses: string) =>
        `Sika a ɛbaa mu yi nea ɛfirii mu ${period}: ${net} (nea wotɔn ${sales}, ka ${expenses}). Efi wo nkrataa mu. Ɛnyɛ mfaso.`,
      noExpensesNote: "Wonkyerɛw ka biara, enti ɛrentumi nkyerɛ mfaso.",
      missingDays: (n: number) => `Nna ${n} a wonkyerɛw hwee.`,
      owed: (total: string, lines: string) => `Nkurɔfo de wo ${total}: ${lines}.`,
      owedNone: "Obiara nni wo ka seesei.",
      overdue: (count: number, lines: string) => `Invoice ${count} bere atwam: ${lines}.`,
      overdueNone: "Invoice biara bere nnwaam.",
      overdueLine: (invoice: string, who: string, amount: string, due: string) => `${invoice} a ɛfi ${who}, ${amount}, na ɛsɛ sɛ wɔtua ${due}`,
      record: (what: string, amount: string | null, on: string | null) =>
        `Mahyɛ ${what}${amount ? ` ${amount}` : ""}${on ? ` wɔ ${on} ho` : ""} ma wo. Hwɛ mu na mia Kora. Yɛrenkora hwee kosi sɛ wobɛyɛ saa.`,
      aSale: "nea wotɔn",
      anExpense: "ka",
      report: (period: string) => `Wo amanneɛbɔ a ɛfa ${period} ho ni.`,
      help: "Metumi aka nea wotɔn, ka, anaa sika a ɛbaa mu yi nea ɛfirii mu ɛnnɛ, nnawɔtwe yi, bosome yi anaa bosome a atwam; nea ɔde wo ka; ne invoice a bere atwam. Metumi nso ahyɛ nea wotɔn anaa ka ma wo ama woahwɛ.",
    },
    report: {
      tab: "Amanneɛbɔ",
      periods: { today: "Ɛnnɛ", week: "Nnawɔtwe yi", month: "Bosome yi", last_month: "Bosome a atwam" },
      range: (from: string, to: string) => (from === to ? from : `${from} kosi ${to}`),
      compared: (range: string) => `Yɛde toto ${range} ho`,
      change: (now: string, before: string) => `${now} (kan no: ${before})`,
      noPrevious: "Wonkyerɛw hwee wɔ bere a ɛdii kan no mu, enti biribiara nni hɔ a yɛde bɛtoto ho.",
      invoicesTitle: "Invoice",
      issued: (count: number, total: string) => (count === 0 ? "Wommaa invoice biara wɔ saa bere yi mu." : `Wode invoice ${count} mae, ne nyinaa ${total}.`),
      collected: (amount: string) => `Wonyaa ${amount} fi invoice so wɔ saa bere yi mu (ɛka nea wotɔn ho dedaw).`,
      owedNow: (amount: string, overdue: string) => `Nea wɔde wo seesei: ${amount}; emu ${overdue} bere atwam.`,
      download: "Twe nkrataa no (CSV)",
      downloadHint: "Nkrataa nyinaa a ɛwɔ saa bere yi mu, ne nea woatwa mu. Ebue wɔ Excel, Google Sheets anaa Numbers mu.",
      readAloud: "Kenkan amanneɛbɔ no dennen",
      spoken: (period: string, sales: string, expenses: string, net: string) =>
        `Amanneɛbɔ a ɛfa ${period} ho. Nea wotɔn ${sales}. Ka ${expenses}. Sika a ɛbaa mu yi nea ɛfirii mu ${net}. Efi wo nkrataa mu, ɛnyɛ mfaso.`,
    },
    tabs: { money: "Nea wotɔn ne ka", invoices: "Invoice", report: "Amanneɛbɔ" },
    inv: {
      owed: "Ka a nkurɔfo de wo",
      overdueCount: (n: number) => `Invoice ${n} bere atwam`,
      noneOwed: "Obiara nni wo ka seesei.",
      newInvoice: "Invoice foforo",
      newInvoiceHint: "Ka kyerɛ adetɔfo sɛ ɔntua",
      byCustomer: "Hena na ɔde dɛn",
      overduePart: (amount: string) => `${amount} bere atwam`,
      invoices: "Invoice",
      none: "Invoice biara nni hɔ.",
      status: { unpaid: "Wɔntuaa", part_paid: "Wɔatua bi", paid: "Wɔatua", cancelled: "Woatwa mu" },
      overdue: "Bere atwam",
      due: (day: string) => `Ɛsɛ sɛ wɔtua ${day}`,
      issued: (day: string) => `Wode mae ${day}`,
      total: "Ne nyinaa",
      paid: "Nea wɔatua",
      outstanding: "Nea aka",
      items: "Nneɛma",
      howToPay: "Sɛnea wobɛtua",
      payments: "Sika a wonyae",
      receipt: "Receipt",
      recordPayment: "Kyerɛw sika a wonyae",
      shareRequest: "Sika abisade",
      cancelInvoice: "Twa invoice no mu",
      cancelTitle: "Wopɛ sɛ wotwa invoice yi mu?",
      cancelHint: "Invoice a wɔntuaa hwee nko ara na wubetumi atwa mu. Ɛbɛtena hɔ sɛ woatwa mu.",
      cancelledBecause: (reason: string) => `Woatwa mu: ${reason}`,
      notIncome: "Invoice nyɛ mfaso ɛ. Sika no yɛ nea wotɔn bere a wokyerɛw sɛ wɔatua.",
      customer: "Adetɔfo",
      newCustomer: "Adetɔfo foforo",
      customerName: "Adetɔfo no din",
      customerPhone: "Adetɔfo no fon (ɛho nhia)",
      addCustomer: "Fa adetɔfo ka ho",
      category: "Ɛyɛ dɛn ho?",
      categories: { goods: "Nneɛma", services: "Adwuma a woyɛe" },
      item: "Ade",
      qty: "Dodow",
      price: "Bo (GH₵)",
      addItem: "Fa ade foforo ka ho",
      removeItem: (n: number) => `Yi ade ${n} fi hɔ`,
      issuedOn: "Invoice da",
      dueOn: "Da a ɛsɛ sɛ wɔtua",
      payNote: "Sɛnea adetɔfo no betua wo (ɛho nhia)",
      payNoteHint: "Wo ara wo nsɛm, te sɛ wo MoMo nɔma ne wo din. Hwɛ no yiye: ɛhɔ na adetɔfo de sika bɛkɔ.",
      create: "Yɛ invoice no",
      amountOwed: (amount: string) => `Nea aka: ${amount}`,
      payAmount: "Sika a wonyae (GH₵)",
      payMethod: "Ɔkwan bɛn so na wɔtuae?",
      payDate: "Da a wonyae",
      savePayment: "Kora",
      paymentOnly: "Eyi kyerɛw sika a wonya dedaw. Wɔmmfa sika biara nkɔ anaa wɔnnye.",
      requestTitle: "Sika abisade",
      requestHint: "Wo ara na wode bɛkɔ. App no ntumi mfa nkra nkɔma adetɔfo na ɛnnye sika.",
      share: "Kyɛ",
      copy: "Kɔpi",
      copied: "Wɔakɔpi",
      sms: "Bue wɔ SMS mu",
      receiptTitle: (label: string) => `Receipt ${label}`,
      close: "To mu",
    },
    msg: {
      request: (p: { customer: string; business: string; invoice: string; issued: string; total: string; paid: string | null; owed: string; due: string; items: string[]; howToPay: string | null }) =>
        [
          `Agoo ${p.customer}, me ne ${p.business}.`,
          `Invoice ${p.invoice} a efi ${p.issued}: ${p.total}.`,
          ...p.items,
          ...(p.paid ? [`Nea woatua: ${p.paid}.`] : []),
          `Nea ɛsɛ sɛ wotua: ${p.owed}, ansa na ${p.due} aba.`,
          ...(p.howToPay ? [`Sɛnea wobɛtua: ${p.howToPay}`] : []),
          "Medaase.",
        ].join("\n"),
      receipt: (p: { business: string; label: string; customer: string; amount: string; method: string; day: string; invoice: string; total: string; cancelled: string | null }) =>
        [
          p.business,
          `Receipt ${p.label}`,
          `Yɛanya afi ${p.customer} hɔ: ${p.amount} wɔ ${p.method} so, ${p.day}.`,
          `Ɛyɛ invoice ${p.invoice} (ne nyinaa ${p.total}).`,
          ...(p.cancelled ? [`WOATWA MU: ${p.cancelled}`] : []),
        ].join("\n"),
    },
    sheet: {
      saleTitle: "Kyerɛw nea wotɔn",
      expenseTitle: "Kyerɛw ka",
      amount: "Sika dodow (GH₵)",
      category: "Ɛho ahorow",
      method: "Ɛkwan bɛn so na wotuaa?",
      date: "Da",
      note: "Nsɛm (ɛho nhia)",
      notePlaceholder: "Sɛ nhwɛso: emo kotoku 3",
      save: "Kora",
      recordOnly: "Ɛkyerɛw nko ara. Wɔmmfa sika biara nkɔ anaa wɔnnye.",
      close: "To mu",
      badAmount: "Kyerɛw sika dodow, te sɛ 25 anaa 25.50.",
      fromCommand: "Yɛahyɛ mu firi nea wobisae. Hwɛ biribiara mu, na kora.",
    },
  },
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
    runsUntil: (date: string) => `Ɛbɛyɛ adwuma kosi ${date}`,
    eachTimeNote: "Ɛbisa wo bere biara: provider yi nni pene a ɛtena hɔ daa, enti sika soma biara twɛn sɛ wobɛsi so dua na woapene provider prompt no so.",
    control: {
      title: "Ɛfi boafoɔ no hɔ",
      pause: "Gyae kakra",
      resume: "San sɔ",
      stopAll: "Gyae mmara nyinaa",
      change: "Sesa mmara yi",
      notNow: "Ɛnnɛ deɛ, daabi",
      ask: { pause: "Mmara bɛn na wopɛ sɛ wogyae kakra?", resume: "Mmara bɛn na wopɛ sɛ wosan sɔ?", change: "Mmara bɛn na wopɛ sɛ wosesa?" },
      askOne: { pause: "Gyae mmara yi kakra?", resume: "San sɔ mmara yi? Sika bɛtumi akɔ bio wɔ n'anohyeto mu.", change: "Sesa mmara yi?" },
      stopAllAsk: "Gyae mmara nyinaa kakra? Sika biara nkɔ ankasa kɔsi sɛ wobɛsan asɔ.",
      done: { pause: (name: string) => `Wɔagyae ${name} kakra.`, resume: (name: string) => `Wɔasan asɔ ${name}.`, stop_all: () => "Wɔagyae mmara nyinaa kakra." },
      back: "San kɔ boafoɔ no hɔ",
      none: {
        pause: (account: string | null) => (account ? `Mmara biara a ɛde ${account} di dwuma nyɛ adwuma, enti biribiara nni hɔ a wobɛgyae.` : "Mmara biara nyɛ adwuma, enti biribiara nni hɔ a wobɛgyae."),
        resume: (account: string | null) => (account ? `Mmara biara a wɔagyae a ɛde ${account} di dwuma nni hɔ.` : "Mmara biara nni hɔ a wɔagyae."),
        change: (account: string | null) => (account ? `Mmara biara nde ${account} nni dwuma. Wobɛtumi ayɛ foforɔ.` : "Wonni mmara biara. Wobɛtumi ayɛ foforɔ."),
        stop_all: () => "Mmara biara nyɛ adwuma, enti biribiara nni hɔ a wobɛgyae.",
      },
    },
    check: {
      button: "Hwɛ seesei",
      label: (account: string) => `Sika a wo fon kyerɛ sɛ ɛwɔ ${account} mu (GH₵)`,
      help: "Provider yi nkyerɛ yɛn wo sika dodoɔ, enti kyerɛw dea wohu wɔ ne menu anaa SMS mu. Nkyerɛw wo PIN da.",
      submit: "Hwɛ",
      prepared: (amount: string) => `${amount} asiesie sɛ ɛbɛkɔ. Biribiara rennkɔ kosi sɛ wobɛpene so.`,
      review: "Hwɛ na pene so",
      waiting: "Sika soma bi a efi mmara yi mu retwɛn wo dedaw. Pene so anaa twa mu kane.",
      nothing: (reason: string) => `Biribiara nni hɔ a ɛbɛkɔ: ${reason}`,
    },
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
        `Sɛ wosɔ a, yɛbisa ${provider} sɛ ɔmpene so daa (mandate), sɛ ɛwɔ hɔ a. Sɛ ɛnni hɔ a (te sɛ MTN MoMo), sika biara a ɛbɛkɔ no bɛtwɛn wo ma woapene so wɔ wo fon so. Yɛremmisa wo PIN wɔ ha da.`,
      editWarning: "Sɛ wokora nsakrae no a, mmara no bɛgyina kosi sɛ wobɛpene so bio.",
      invalidAmount: "Kyerɛw sika te sɛ 1,000 anaa 1000.50",
      dailyLimit: "Da biara anohyeto (GH₵)",
      dailyLimitHint: "Sika dodoɔ a ɛbɛtumi akɔ da koro. Ɛho hia ansa na woasɔ mmara no.",
      draftedTitle: "Yɛahyɛ mu ama wo",
      chooseAccount: "Paw baako",
      drafted: "Yɛahyɛ yei mu ama wo. Hwɛ biribiara yie. Yɛremfa nsie anaa yɛrensɔ no kosi sɛ wobɛmia button a ɛwɔ aseɛ ha.",
      draftedMissing: (parts: string[]) => `Nea aka a ɛsɛ sɛ wohyɛ mu: ${parts.join(" ne ")}.`,
      missingParts: { source: "akawnt a wopɛ sɛ wode anohyeto to so", destination: "baabi a nea ɛboro so no bɛkɔ", keep: "sika dodoɔ a wopɛ sɛ wokora" },
    },
  },
  receipt: {
    view: "Hwɛ receipt",
    title: "Receipt",
    close: "To mu",
    paid: "Sika no akɔ yie",
    number: "Receipt nɔma",
    date: "Da a wotuaeɛ",
    amount: "Sika dodoɔ",
    fee: "Ka",
    total: "Deɛ wotuaeɛ nyinaa",
    to: "Wotua maa",
    number_phone: "Fon nɔma",
    account: "Account nɔma",
    reference: "Nɔma",
    network: "Network",
    bank: "Bank",
    biller: "Biller",
    bundle: "Bundle",
    token: "Token (DEMO)",
    from: "Firi",
    providerReference: "Provider nɔma",
    transaction: "Transaction ID",
    cashFrom: "Sika firi agent",
    cashBy: "Wode gu agent hɔ",
    intoWallet: "Kɔɔ wallet mu",
    agentCode: "Agent nɔma",
    agentArea: "Agent no beaeɛ",
    yourReference: "Wo reference",
    demoNote: "Yei yɛ nhwɛsoɔ tua. Sika ankasa biara ankɔ baabiara.",
    pinNote: "Yɛremmisa wo PIN, password anaa code da.",
    share: "Kyɛ",
    download: "Twe gu wo so",
    copied: "Yɛakɔpi receipt no. Wobɛtumi de akɔ baabiara.",
    shareFailed: "Yɛantumi ankyɛ. Fa Download no di dwuma.",
    loading: "Yɛrenya receipt no…",
    notReady: "Receipt no nni hɔ seesei. Provider no si so dua sɛ sika no akɔ a, yɛde bɛma wo.",
  },
  cash: {
    title: "Sika ne agent",
    demo: "DEMO: wallets a ɛnyɛ ankasa. Agents a wɔwɔ ha nyinaa nyɛ nnipa ankasa. Wo ne agent no nko ara na mo sesa sika.",
    withdraw: "Yi sika",
    deposit: "De sika gu mu",
    wallet: "Wallet",
    bankNote: "Wontumi mfa bank account nyɛ adwuma wɔ mobile money agent hɔ.",
    amount: "Sika dodoɔ (GH₵)",
    amountError: "Kyerɛw sika dodoɔ firi GH₵1.00 kɔsi GH₵10,000.00.",
    agentCode: "Agent nɔma",
    agentHelp: "Nɔma a ɛwɔ agent no board anaa ID card so.",
    check: "Hwɛ agent no",
    authorised: "Agent a wɔama no tumi",
    nearby: "Agents a wɔbɛn wo a wɔyɛ wallet yi ho adwuma",
    nearbyNone: "Agent biara nni demo yi mu a ɔyɛ wallet yi ho adwuma.",
    serves: (networks: string) => `Ɔyɛ ${networks}`,
    continue: "Kɔ so",
    confirmTitle: (withdraw: boolean) => (withdraw ? "Hwɛ ansa na woayi" : "Hwɛ ansa na wode agu mu"),
    agent: "Agent",
    area: "Baabi",
    youGet: "Sika a wobɛnya",
    youGive: "Sika a wode bɛma agent no",
    fee: "Ka",
    feeNone: "GH₵0.00 (wontua hwee wɔ demo yi mu)",
    debited: "Deɛ ɛbɛfiri wo wallet mu",
    arrives: "Deɛ ɛbɛba wo wallet mu",
    yourReference: "Wo reference",
    referenceHelp: "Ka reference yi kyerɛ agent no.",
    confirmWithdraw: "Si so dua na ma ho kwan",
    confirmDeposit: "Si deposit no so dua",
    change: "Sesa nsɛm no",
    cancel: "Gyae",
    approveTitle: "Pene so wɔ wo provider prompt so",
    approveHelp: "Wo provider bɛbisa wo PIN wɔ ne screen so. Yɛnhunu. Mfa sika biara nkɔ seesei.",
    approved: "Mapene so",
    demoControls: "Demo nhyehyɛeɛ (ɛgyina wo ananmu wɔ provider prompt so)",
    simulateApprove: "Pene so wɔ provider prompt so",
    simulateDecline: "Pow",
    depositTitle: "Fa wo sika ma agent no",
    depositHelp: (amount: string, reference: string) => `Fa ${amount} ma agent no na ka wo reference ${reference} kyerɛ no. Ɔde bɛfiri ne fon so akɔ wo wallet mu. Wompene hwee so, na obiara nnsa wo PIN.`,
    depositWait: "Twɛn ma wɔnsi so dua ansa na woakɔ.",
    checkArrived: "Hwɛ sɛ aba",
    notYet: "Ɔmfa mmaa da. Ka kyerɛ agent no ma ɔmfa, na hwɛ bio.",
    agentDemo: "Demo nhyehyɛeɛ (ɛgyina agent no ananmu)",
    agentSends: "Agent no de kɔ",
    releaseTitle: "Wɔasi so dua: agent no bɛtumi ama wo sika no",
    releaseHelp: (amount: string) => `Wo provider asi so dua. Gye ${amount} firi agent no hɔ seesei na kan ansa na woakɔ.`,
    holdTitle: "Wɔnsii so dua: mfa sika biara",
    holdHelp: "Agent no nnfa sika mma wo kɔsi sɛ wo provider bɛsi so dua. Twɛn na hwɛ bio.",
    failedTitle: "Ɛnwieeɛ",
    failedHelp: "Wɔamfa hwee amfi wo wallet mu, anaa wɔde bɛsan aba. Sika biara nnsesa nsa.",
    arrivedTitle: "Deposit no aba",
    arrivedHelp: (amount: string, wallet: string) => `${amount} aba wo ${wallet} mu.`,
    depositPendingTitle: "Wɔnsii deposit no so dua",
    depositPendingHelp: "Agent no de akɔ, nanso network no nsii so dua. Kora wo reference na hwɛ bio.",
    checkAgain: "Hwɛ bio",
    providerReference: "Provider nɔma",
    another: "Hyɛ foforɔ ase",
    backHome: "San kɔ Home",
    reportTitle: "Bɔ ɔhaw bi ho amanneɛ",
    reportHelp: "Yɛde wo references bɛkɔ support. Obi bɛhwɛ ho. Nkyerɛw PIN anaa code da.",
    reasons: {
      cash_not_given: "Agent no amma me sika no",
      money_not_arrived: "Me deposit no amma",
      charged_but_failed: "Wɔyii sika nanso ɛanyɛ yie",
      wrong_amount: "Sika dodoɔ no nyɛ",
      other: "Adeɛ foforɔ",
    },
    reportNote: "Deɛ ɛsiiɛ (wopɛ a)",
    send: "Fa amanneɛ no kɔ",
    reported: (caseId: string) => `Yɛanya. Wo case nɔma ne ${caseId}.`,
  },
  queue: {
    openBills: "Bue Bills",
    openCash: "Bue Cash",
    openInsights: "Bue Insights",
    openSafety: "Bue Ahobammɔ",
    reviewRule: "Hwɛ mmara no",
    openRules: "Bue mmara",
    next: (what: string) => `Deɛ ɛdi hɔ: ${what}`,
    skip: "Twa mu",
    waiting: (n: number) => `Biribi ${n} aka wɔ wo nkra no mu`,
  },
  activityMenu: {
    title: "Wɔ wo network menu mu",
    ask: "Ɛkɔeɛ anaa? Mɛkora wɔ Activity mu.",
    yes: "Ɛkɔeɛ",
    no: "Ɛankɔ",
    saved: "Yɛakora wɔ Activity mu.",
    search: "Hwehwɛ: din, nɔma, network anaa sika dodoɔ",
    kind: { send: "Somaa sika", bill: "Tuaa ka", bank_send: "Bank transfer", loan: "Loan", data: "Data bundle", cash_out: "Yii sika", cash_in: "De sika guu mu", airtime: "Credit" },
    status: { started: "Wɔafiti aseɛ: ɛkɔeɛ anaa?", successful: "Ɛkɔeɛ", failed: "Ɛankɔ", unknown: "Yɛnnim: hwɛ wo approvals ansa na woasan ayɛ bio" },
    by: { network: "network no nkra", person: "wo na wokaeɛ" },
  },
  wallet: {
    title: "Me MoMo wallet",
    explainPhone: "Fa bata kwa: app no bɛkenkan wo network MoMo nkra (sika dodoɔ, hwan, sika a aka) wɔ fon yi so. Wo sika ne wo nsɛm a atwam bɛyɛ foforɔ ankasa.",
    explainWeb: "Fa bata kwa: fa wo network MoMo nkra baako (deɛ ɛwɔ sika a aka) to chat no mu. Android app no mu deɛ, ɛyɛ ne ho.",
    link: "Fa me MoMo wallet bata (kwa)",
    linking: "Ɛrebata…",
    paste: "Fa MoMo nkra to mu",
    privacy: "MTN MoMo, Telecel Cash ne AT Money nkra nko ara na ɛkenkan, ɛnkenkan nkra foforɔ, ɛnkenkan PIN anaa code da. Wobɛtumi adum no berɛ biara.",
    asOf: (when: string) => `Firi network no nkra a ɛbaa ${when}`,
    from: (who: string | null) => (who ? `Firi ${who}` : "Sika baeɛ"),
    to: (who: string | null) => (who ? `Kɔɔ ${who}` : "Sika kɔeɛ"),
    linkedPhone: "Abata: MoMo nkra foforɔ a ɛba fon yi so no, ɛkenkan no ntɛm ara.",
    waiting: "Abata fon yi so. Yɛanhu MoMo nkra biara wɔ nnafua 30 a atwam mu: wo balance bɛba wɔ MoMo nkra a edi hɔ no mu.",
    turnOff: "Dum",
    linkedPasted: "Abata firi nkra a wode too mu no. Android app no mu deɛ, ɛyɛ ne ho.",
    unlink: "Yi bata no na pepa deɛ wɔakenkan",
    numberLabel: "Wo MoMo nɔma",
    networkLabel: "Ne network",
    fromSim: (net: string) => `${net}, firi wo SIM so`,
    numberHint: "Nɔma a wode kɔɔ mu no bata ntɛm ara; nɔma foforɔ deɛ, yɛde code bɛbrɛ wo wɔ nkra mu.",
    codeSent: (n: string) => `Yɛde code a ɛyɛ nɔma 6 akɔma ${n}. Kyerɛw no wɔ ha.`,
    codeShown: (c: string) => `Ansa na yɛbɛfi ase no, code no da ha: ${c}`,
    codeLabel: "Code a ɛwɔ nkra no mu",
    cancel: "Gyae",
    next: "Fa nɔma yi bata",
    verify: "Hwɛ sɛ ɛteɛ",
    verified: "wo nɔma",
    addNumber: "Fa wo MoMo nɔma ka ho na wie bata no",
    needMessagesPhone: "Nɔma no abata. Sɛ wopɛ wo sika ne nsɛm a atwam a, ma app no kwan na ɛnkenkan wo network MoMo nkra.",
    needMessagesWeb: "Nɔma no abata. Sɛ wopɛ wo sika ne nsɛm a atwam a, fa wo network MoMo nkra baako to chat no mu (Android app no mu deɛ, ɛyɛ ne ho).",
    readMessages: "Kenkan me MoMo nkra (sika ne nsɛm a atwam)",
    linkErrors: { bad_phone: "Ɛnyɛ Ghana fon nɔma.", too_many_codes: "Wonya code mmiɛnsa nnɛ dada. Sɔ ɔkyena, anaa fa nɔma a wode kɔɔ mu no bata.", sms_unavailable: "Yɛntumi mmrɛ nkra seesei. Fa nɔma a wode kɔɔ mu no bata, anaa sɔ akyire yi.", wrong_code: "Code no nteɛ.", code_expired: "Code no bere atwam. San kɔ na bisa foforɔ.", too_many_tries: "Code a ɛnteɛ dodoɔ. San kɔ na bisa foforɔ.", no_code: "Bisa code kane.", unreachable: "Yɛantumi anka server no. San sɔ bio." } as Record<string, string>,
    activityTitle: "Firi wo MoMo nkra mu",
    confirmed: "Ɛyɛ · firi network no nkra mu",
    noPermission: "Fon no amma kwan ankenkan nkra. Wobɛtumi ama kwan wɔ Settings → Apps → Voice Finance → Permissions → SMS.",
    historyDenied: "Abata ama nkra foforɔ. Sɛ wopɛ nnafua 30 a atwam nso a, ma kwan wɔ fon no settings mu.",
    unavailable: "App yi version ntumi nkenkan nkra nnya. Yɛ Android app no foforɔ.",
    unreachable: "Yɛantumi anka server no seesei; nkra foforɔ deɛ ɛbɛkenkan.",
    readAgain: "Kenkan me nkra no bio",
    read: (n: number) => `Makenkan MoMo nkra ${n} a efi nnafua 30 a atwam mu.`,
    unreadable: (n: number) => `Mahu MoMo nkra ${n} nanso mintumi nkenkan seesei. Fa baako to chat no mu.`,
    unlisted: (names: string) => `Nkra a ɛte sɛ MoMo fi “${names}”, din a app no nnim. Fa baako to chat no mu.`,
    onlySecret: (n: number) => `Mahu MoMo nkra ${n}, ne nyinaa fa PIN anaa code ho, enti menkenkan biara.`,
  },
  spendCard: { title: "Ɔsram yi", count: (n: number) => `tua ${n} a afiri wo MoMo nkra, wo menu ne app no mu` },
  budgets: {
    title: "Bosome biara budget",
    empty: "Fa budget si hɔ ma aduane, kwan so ka, bills anaa biribi foforɔ, na hu deɛ aka. Ka “fa sidi 300 budget ma aduane”.",
    start: "Yɛ bi wɔ chat mu",
    near: (left: string) => `Ɛreduru: aka ${left} bosome yi`,
    over: (by: string) => `Woaboro so ${by} bosome yi`,
    note: "Ɛkan tua a woyɛ wɔ ha ne wo MoMo nkra. Budget kyerɛ wo nko ara; ɛnsi tua biara kwan.",
  },
  susu: {
    title: "Susu",
    empty: "Kan wo susu: deɛ woatua ne bere a ɛbɛduru wo so. Ka “Metua sidi 50 wɔ me susu mu nnawɔtwe biara”.",
    start: "Fa bi ka ho wɔ chat mu",
    every: (amount: string, frequency: "daily" | "weekly" | "monthly") => `${amount} ${{ daily: "da biara", weekly: "nnawɔtwe biara", monthly: "bosome biara" }[frequency]}`,
    times: (n: number) => `woatua mprɛ ${n}`,
    received: (amount: string) => `Wonyaa ${amount}`,
    note: "Sika no wɔ wo kuo anaa susu boafoɔ nkyɛn; app no kan nko ara.",
  },
  debts: {
    title: "Hwan na ɔde hwan ka",
    empty: "Hyɛ sika a wode bɔ bosea ne deɛ wobɔ no nsow. Ka “Ama de me ka 50” anaa “Mede Kofi ka 20”. Sɛ wɔtua wɔ MoMo so a, ɛbɛhyɛ no nsow sɛ wɔatua.",
    start: "Fa bi ka ho wɔ chat no mu",
    owedToMe: "Wɔde wo ka",
    iOwe: "Wode ka",
    paid: (paid: string, of: string) => `Wɔatua ${paid} wɔ ${of} mu`,
    note: "Wo ankasa wo nkrataa: sika biara nkɔ baabiara, na yɛmfrɛ obiara.",
  },
  goals: {
    title: "Botaeɛ a wokora sika ma",
    empty: "Wonni botaeɛ biara nnya. Ka kyerɛ me deɛ worekora ama, sɛ “Mekora sidi 500 ama sukuu ka ansa na March aduru”.",
    start: "Hyɛ botaeɛ wɔ chat no mu",
    by: (date: string) => `Ansa na ${date} aduru`,
    note: "Sika no da baabi a wokora (wo wallet, bank anaa susu). App no kan deɛ woka kyerɛ no nko ara.",
  },
  momoLine: {
    title: "Wo MoMo line",
    network: "Wo network: ɔboafoɔ no bue saa network yi MoMo menu. Wobɛtumi aka nso sɛ “Me network yɛ Telecel”.",
    sim: "SIM a wode yɛ MoMo",
    simAsk: "SIM a wo nɔma a wode kɔɔ mu wɔ so; sɛ fon no ntumi nhu a, ɛbisa wo kane.",
    change: "Sesa",
  },
  iphoneHint: {
    title: "Fa Voice Finance to wo Home Screen so",
    body: "Mia Share button no a ɛwɔ aseɛ, na paw “Add to Home Screen”. Afei ebue te sɛ app.",
    close: "To mu",
  },
  networks: {
    title: "Networks",
    intro: "Paw MTN, Telecel anaa AT na hwɛ deɛ ne mobile money menu yɛ. Wo network ne deɛ boafoɔ no de di dwuma; sesa no berɛ biara wɔ ha anaa ka “Me network ne Telecel”.",
    yours: "Wo network",
    others: "Network foforɔ",
    link: {
      eyebrow: "Fa wo MoMo bɔ mu",
      title: "Wo mobile money",
      looksLike: (phone: string, network: string) => `Ɛte sɛ ${phone} yɛ ${network}. Ɛyɛ nokware? Nɔma a wɔde akɔ network foforɔ so kura n'ahyɛaseɛ dada no, enti hwɛ yie.`,
      pick: (phone: string) => `Network bɛn so na ${phone} wɔ?`,
      yes: (network: string) => `Aane, ${network}`,
      other: "Network foforɔ",
      safe: "Wo sika da wo wallet mu. Yɛbɛma woahwɛ biara so ansa na ɛkɔ, na wo network screen no so nko ara na wobɛkyerɛw wo PIN.",
      done: (network: string) => `Yɛde abɔ mu: ${network}. Ka kyerɛ me sɛ memfa sika nkɔ, menkɔtɔ airtime anaa data, mentua bill anaa menhwɛ wo balance.`,
    },
    use: (name: string) => `Fa ${name}`,
    services: { send: "Soma sika", balance: "MoMo sika", airtime: "Credit dodoɔ", data: "Tɔ data", bills: "Tua ka", loan: "Loans", cash: "Sika ne agent" },
    followMenu: (name: string) => `${name} mfaa anammɔn no nto dwa: bue code no na di menu no akyi.`,
    notPublished: (name: string) => `${name} mfaa yei nto ne website so, enti yɛmmfa mma.`,
    source: {
      official: (name: string) => `Firi ${name} ankasa website.`,
      owner: (name: string) => `App wura (${name} customer) na ɔde maeɛ; ɛnni ${name} website so.`,
      menu: (name: string) => `${name} code; wɔmfaa anammɔn no nto dwa.`,
    },
    ask: "Yɛ no wɔ chat no mu",
    pin: "Wo PIN kɔ network no ankasa screen so nko ara. App yi nhu da.",
    open: "Networks",
    openHelp: "MTN, Telecel anaa AT: deɛ biara yɛ, ne deɛ ɛyɛ wo dea",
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
    typeConnecting: "Meretwe server no… Sɛ ayɛ komm kakra a, ebetumi agye simma baako.",
    typeDemoRules: "Nhwɛsoɔ: nsɛmfua kakra na ɛte aseɛ, ɛnyɛ AI. Kyerɛw sika dodoɔ no wɔ nɔma mu.",
    typeRules: "Ɛte nkyerɛmu tiatia a ɛnyɛ den ase (ɛnyɛ AI). Kyerɛw sika dodoɔ no wɔ nɔma mu.",
    micReal: "Microphone ankasa · Borɔfo nko ara seesei.",
    micRealTwi: "Microphone ankasa · Twi, ɛfa Khaya AI so.",
    micScripted: "Microphone no bɔ nhwɛsoɔ kasasin wɔ ha.",
    micTurnOff: "Dum kasa",
    correctLabel: "Sesa sika dodoɔ no",
    correctPlaceholder: "Sɛ nhwɛsoɔ: fa cedis 150",
    correctHint: "Wobɛnya ka foforɔ na woasi so dua bio. Sɛ wopɛ sɛ wosesa onipa anaa akawnt a, gyae.",
    balanceUnavailable: "Yɛntumi nhu sika no",
    route: {
      fee: (fee: string) => `Ka ${fee}`,
      cheapest: "Ɛka no sua koraa",
      arrival: { instant: "ɛkɔ ntɛm ara", within_minutes: "ebetumi agye simma kakra" },
      status: {
        ok: "",
        insufficient: "Sika a ɛwɔ mu nnɔɔso",
        over_limit: "Ɛboro nea akawnt yi tumi tua prɛko",
        unavailable: "Provider no nnye so",
        not_possible: "Wontumi mfi ha ntua yei",
      },
      note: "Ka biara yɛ akawnt no provider ankasa ka ma saa tua yi. Wo na wopaw; mensesa akawnt mma wo da.",
      how: {
        named: "Akawnt a woka ne din",
        default: "Wo akawnt titiriw",
        chosen: "Akawnt a wopaw",
        cheapest: "Yɛpaw efisɛ wobisaa ka a ɛsua koraa",
      },
      cheapestOf: (count: number) => `ne ka sua sen akawnt ${count} a ebetumi atua no nyinaa`,
      cheaper: (name: string, saving: string, fee: string, arrival: string | null) => `${name} ka bɛyɛ ${saving} sua (ka ${fee}${arrival ? `, ${arrival}` : ""}).`,
      useCheaper: (name: string) => `Fa ${name} tua mmom`,
    },
    risk: {
      title: "Gyina na hwɛ: ebia eyi yɛ nnaadaa",
      cautionTitle: "Yɛsrɛ wo, hwɛ ansa na woasi so dua",
      notProof: "Eyi yɛ kɔkɔbɔ fi nhwehwɛmu kakraa bi mu, ɛnyɛ adanseɛ. Wo nko ara na wobɛtumi asi gyinaeɛ.",
      signal: {
        new_recipient: "Wontuaa onipa yi sika wɔ app yi so da.",
        name_mismatch: "Din a wɔakyerɛw no nyɛ din a na wohwɛ kwan no.",
        large_new_recipient: (amount: string) => `${amount} yɛ sika kɛseɛ a wode rekɔma onipa foforɔ kane.`,
        unusual_amount: (amount: string, typical: string) => `${amount} dɔɔso sen deɛ wotaa de kɔ (bɛyɛ ${typical}).`,
        rapid_payments: (count: number, minutes: number) => `Eyi yɛ tua a ɛtɔ so ${count} wɔ simma ${minutes} mu.`,
        new_device: (_hours: number) => "Wɔde fon yi awura wo akawnt mu nnansa yi ara (ɛnnya nnuruu da baako).",
        failed_sign_ins: (count: number) => `Wɔde fon yi awura mu nnansa yi ara, wɔ code ${count} a ɛnteɛ akyi.`,
        recent_declines: (count: number, minutes: number) => `Wɔpoo tua ${count} wɔ provider prompt no so wɔ simma ${minutes} a atwam no mu.`,
        scam_words: {
          refund_mistake: "Wo nsɛm te sɛ \"wɔde sika kɔmaa wo mfomsoɔ so, san de ma\". Nnaadaafoɔ taa ka yei.",
          prize: "Wo nsɛm ka nkonim ho asɛm. Nkonim ankasa mmisa wo sika kane da.",
          impersonation: "Wo nsɛm ka network, bank anaa agent a ɔrebisa sika. Wɔmmisa wo da sɛ fa sika kɔma obi.",
          investment: "Wo nsɛm ka sika a ɛbɛyɛ mmɔho ho asɛm. Mfasoɔ ntɛm ho bɔhyɛ yɛ nnaadaa a ɛtaa ba.",
          unlock_fee: "Wo nsɛm ka ka a wotua na wɔabue sika ama wo. Eyi yɛ nnaadaa a ɛtaa ba.",
        },
      },
      tips: [
        "Hwɛ wo ankasa wo sika anaa wo statement ansa na wode biribi asan ama.",
        "Frɛ onipa no wɔ nɔma a wonim dada so, ɛnyɛ deɛ ɔde maa wo.",
        "Wo network, bank ne agents mmisa wo PIN da, na wɔnka nkyerɛ wo sɛ fa sika kɔma obi.",
      ],
      acknowledge: "Minim onipa yi na mewɔ ne mu ahotosoɔ, na obiara nka nkyerɛ me deɛ mentua.",
      acknowledgeFirst: "Hyɛ adaka a ɛwɔ soro no agyiraeɛ na si so dua, anaa bɔ ho amanneɛ.",
      report: "Bɔ nnaadaa ho amanneɛ",
      reportHint: "Ɛsiw tua yi kwan (sika biara nkɔeɛ) na ɛkora amanneɛbɔ no ma nhwehwɛmu. Wɔnka nkyerɛ onipa foforɔ no.",
    },
    muteReplies: "Dum nne a ɛka nsɛm no",
    unmuteReplies: "Kenkan mmuaeɛ no dendeenden",
    consentTitle: "Wopɛ sɛ wode wo nne di dwuma?",
    consentBody: [
      "Wo browser dane wo kasa yɛ no nkyerɛwee. Wɔ Chrome mu, nne no kɔ Google hɔ.",
      "Yɛnkora nne no so da. Nkyerɛwee no nko ara na yɛde siesie deɛ wopɛ.",
      "Microphone no dum berɛ a worepene sika soma so. Nka wo PIN, password anaa code da.",
      "Wɔ Twi mu, nne no fa yɛn server so kɔ Khaya AI hɔ ma wɔdane no nkyerɛwee. Khaya mfa nsua hwee, na ɔpopa no wɔ nnafua 30 mu.",
      "Wobɛtumi adum kasa berɛ biara.",
    ],
    consentAllow: "Ma microphone kwan",
    consentLater: "Ɛnnɛ deɛ, mɛkyerɛw",
    tryPhrase: "Ka sɛ",
    tapToSpeak: "Mia na kasa",
    aiOn: "AI boafoɔ no abue: ka no wo ara kwan so, Borɔfo, Twi anaa ne mmienu.",
    noPhoneVoice: "Wo fon nni nne a ɛkenkan mmuaeɛ. Fa “Speech Services by Google” firi Play Store anaa yɛ no foforɔ, na bue app no bio.",
    homeAsk: "Wo pɛ sɛ meboa wo dɛn?",
    homeAskNamed: (name: string) => `Agoo ${name}, ɛdeɛn na menyɛ mma wo ɛnnɛ?`,
    chat: {
      intro: "Mene wo sika ho boafoɔ. Kyerɛw anaa kasa, Borɔfo anaa Twi mu, na mɛsiesie ama wo. Biribiara nkɔ kosi sɛ wobɛpene so wɔ wo fon so.",
      suggestions: "Sɔ hwɛ",
      help: "Dɛn na wobɛtumi ayɛ?",
      balance: "Kyerɛ me sika dodoɔ",
      spent: "Sɛn na mesɛee nnawɔtwe yi?",
      airtime: "Hwɛ me credit dodoɔ",
      send: "Soma sika",
      sendPrefill: "Fa sidi ",
      scanBill: "Twa bill anaa receipt mfonin",
      buyAirtime: "Tɔ credit",
      airtimePrefill: "Tɔ credit sidi 5 ma ",
      callSomeone: "Frɛ obi",
      callPrefill: "Frɛ ",
      goals: "Sika korabea botaeɛ",
      goalsAsk: "Me botaeɛ",
      photoPay: (number: string, amount: string) => `📷 Firi mfonin no mu: tua${amount} ma ${number}`,
      photoMerchant: (id: string, amount: string) => `📷 Firi mfonin no mu: tua${amount} ma MoMo Pay merchant ${id}`,
      scanReading: "Merekenkan bill no wɔ wo fon so… (mfonin no tena wo fon so)",
      scanNoPayee: (amount: string) => `Mehunu sɛ ne nyinaa yɛ ${amount}, nanso menhunu obi a wɔbɛtua no: MoMo nɔma anaa MoMo Pay merchant ID biara nni so. Twa adetɔfoɔ no MoMo Pay sticker no mfonin, anaa ka sɛ, "Send ${amount.replace("GH₵", "")} cedis to 024 123 4567".`,
      scanUnreadable: "Mantumi ankenkan bill no. San twa mfonin a ɛda hɔ pefee wɔ hann mu, anaa ka biller no, akawnt nɔma ne sika dodoɔ kyerɛ me.",
      newChat: "Nkɔmmɔ foforɔ",
      title: "Ɔboafoɔ",
    },
    homeAskHint: "Mia na kasa wɔ Borɔfo anaa Twi mu",
    listening: "Meretie…",
    processing: "Meyɛ ho adwuma…",
    understanding: "Merete aseɛ…",
    talking: "Yɛrekasa: mɛtie wo bio wɔ mmuaeɛ biara akyi. Ka “gyae” na yɛawie.",
    endTalk: "Wie",
    mode: {
      toggle: "Nne kwan",
      title: "Nne kwan",
      listening: "Meretie",
      thinking: "Meredwene",
      speaking: "Merekasa",
      paused: "Mia kurukuruwa no na kasa",
      hint: "Ka deɛ wohia, anaa “gyae” na yɛawie.",
      you: "Wo",
      mute: "Dum",
      unmute: "Sɔ",
      end: "Wie",
      type: "Kyerɛw",
      details: "Hwɛ nsɛm no",
      orb: "Kasa",
    },
    stop: "Gyae",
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
    account: "Account nɔma",
    bank: "Bank",
    from: "Efi",
    to: "Kɔ",
    fee: "Ka a wobɛtua",
    total: "Ne nyinaa",
    confirmAndAuthorise: "Si so dua na pene so",
    call: { title: "Frɛ", button: "Frɛ", note: "Wo fon dialer bɛbue a nɔma no wɔ so. Wo ara na wobɛmia call; app no mfrɛ ne ho." },
    ussd: {
      titles: { send: "Fa wo MTN MoMo menu soma", balance: "Hwɛ wo MoMo sika", momo: "Fa wo MTN MoMo menu yɛ", airtime_balance: "Hwɛ wo credit", data: "Tɔ data", mashup: "MTN Mashup", bill: "Fa wo MTN MoMo menu tua ka", bank_send: "Fa wo bank menu soma", bank_balance: "Hwɛ wo bank sika", loan: "MoMo loan", cash_out: "Yi sika wɔ MTN MoMo agent hɔ", cash_in: "De sika gu mu wɔ MTN MoMo agent hɔ", airtime: "Fa wo MTN MoMo menu tɔ credit" },
      cashOutSteps: [
        "Kɔ MTN MoMo agent a wɔama no tumi (kiosk anaa shop a ne din wɔ so). Ka sika dodoɔ no kyerɛ no; mma obiara wo PIN da.",
        "Pene so wɔ wo ankasa fon so nko ara, na sika dodoɔ a wobisaeɛ no nko ara. Kenkan agent no din ne sika dodoɔ no ansa na woakyerɛw wo PIN.",
        "Kan sika no ansa na woafi hɔ, na twɛn MTN ankasa nkra (firi MTN, ɛnyɛ agent no fon).",
      ],
      cashInSteps: [
        "Kɔ MTN MoMo agent a wɔama no tumi. Ma no sika no ne wo nɔma; agent no de bɛkɔ wo wallet mu.",
        "Hwɛ nɔma a agent no kyerɛw no ansa na ɔde akɔ.",
        "Twɛn MTN ankasa nkra ansa na woafi hɔ (firi MTN, ɛnyɛ agent no fon). Wonhia PIN sɛ wobɛgye sika.",
      ],
      cashOutMenu: "Sɛ agent no ka sɛ wo ara nhyɛ aseɛ a, bue wo MoMo menu na di MTN nkyerɛkyerɛ akyi.",
      telecelAtm: "Telecel Cash nso ma wotumi yi sika wɔ ATM a card nnim: *110# → Withdraw Cash → From ATM de voucher ma wo simma 10, wɔ Ecobank ne Absa ATM so. Yɛ no berɛ a woduru ATM no ho nko ara, na mma obiara.",
      noAgentList: "Mintumi nkyerɛ agent a wɔbɛn wo nnya: network biara mfaa ne agent list mmaa app yi.",
      airtimeFor: "Ma",
      ownNumber: "Wo ankasa wo nɔma",
      bundle: "Bundle",
      bundlePicked: "Fon no bɛpaw no wɔ network no ankasa list so sɛ ɛwɔ hɔ a; anyɛ saa a ɛbɛkyerɛ wo list no. Wode wo PIN na ɛpene so.",
      bundleTip: "Afotu: ka bundle no ka w'abisadeɛ ho (sɛ \"tɔ 1GB data\" anaa \"weekly bundle\") na fon no bɛpaw ama wo wɔ menu no mu.",
      toBank: "Kɔ bank",
      accountNumber: "Account nɔma",
      bankFollow: (bank: string) => `Mia button no, frɛ, na di ${bank} menu akyi: paw sika a ɛkɔ bank foforɔ so (GIP), na kyerɛw bank, account nɔma ne sika dodoɔ a ɛwɔ aseɛ ha no berɛ a wɔbisa.`,
      bankBalanceFollow: (bank: string) => `Mia button no, frɛ, na paw balance wɔ ${bank} menu mu.`,
      bankPin: (bank: string) => `Wo PIN kɔ ${bank} screen no so nko ara. App yi nhu da. Ɛsɛ sɛ wo bank USSD ayɛ krado ama wo account (bisa wo bank sɛ ɛnyɛ krado a).`,
      bankSource: { official: "", press: "Code yi firi kaseɛbɔ mu, ɛnyɛ bank no ankasa website: hwɛ sɛ ɛmmue a.", third_party: "Code yi firi baguam list mu, ɛnyɛ bank no ankasa website: hwɛ sɛ ɛmmue a." },
      biller: "Ka",
      theBill: "ka no",
      account: "Meter anaa account nɔma",
      billSteps: {
        mtn: (biller: string) => ["Paw “MoMo Pay & Pay Bill”, afei “Pay Bill”.", `Paw ${biller}, na di MTN nkyerɛkyerɛ akyi (meter anaa account nɔma, sika dodoɔ).`, "Kyerɛw wo MoMo PIN wɔ MTN screen no so na ama kwan."],
        telecel: (biller: string) => ["Paw “Make Payments”, afei “Pay Bill”.", `Paw ${biller} sɛ ɛwɔ hɔ a, na di Telecel nkyerɛkyerɛ akyi.`, "Kyerɛw wo Telecel Cash PIN wɔ Telecel screen no so na ama kwan."],
        at: null,
      },
      telecelEcg: "ECG de, Telecel ankasa kyerɛ Telecel Play app no.",
      open: (code: string) => `Bue ${code}`,
      number: "Nɔma a wobɛkyerɛw",
      amount: "Sika dodoɔ",
      reference: "Nkyerɛkyerɛmu",
      copy: "Yɛ copy",
      copied: "Ayɛ copy",
      guide: {
        intro: "Mia button no na frɛ, na afei wɔ MTN menu no mu:",
        choose: (option: string) => `Paw “${option}”.`,
        otherNetworks: "Sɛ wɔnni MTN so a, paw “Other Networks” mmom sen “MoMo User”.",
        phone: (n: string) => `Kyerɛw ${n}.`,
        phoneAgain: (n: string) => `Kyerɛw ${n} bio de si so dua.`,
        amount: (a: string) => `Kyerɛw ${a}.`,
        reference: (r: string) => `Kyerɛw nkyerɛkyerɛmu “${r}”.`,
        pin: "Kyerɛw wo MoMo PIN wɔ MTN screen no so de pene so.",
        securityCode: "MTN bɛkyerɛ wo code bi: fa di dwuma wo ara na mma obiara nhu.",
        wait: "Twɛn MTN nkrasɛm a ɛsi so dua no.",
      },
      follow: "Mia button no, frɛ, na di MTN nkyerɛkyerɛ a ɛba wo screen so akyi.",
      pin: "Wo PIN kɔ MTN screen no so nko ara. App yi nhu da.",
      notHere: "Yei kɔ so wɔ MTN menu mu, enti ɛrenna Activity ha.",
      iphone: (code: string) => `Sɛ biribiara ammue a (iPhone binom), fa wo nsa frɛ ${code}.`,
      iphoneNoAuto: "Wɔ iPhone so, Apple mma app anaa website biara nfrɛ MTN code anaa ntumi menu no ankasa. Ɛyɛ adwuma wɔ Voice Finance app a ɛwɔ Android so.",
      whichNetwork: "Wo mobile money network",
      networkNote: (name: string) => `Yɛde wo ${name} menu na ɛredi dwuma. Network foforɔ? Ka “Me network ne MTN”, “Telecel” anaa “AT”.`,
      manualOnly: (name: string) => `${name} so de, fon no bue menu no na wo ara na wofa mu. Ɛno ankasa tumi yɛ no MTN nko ara so seesei.`,
      opening: (code: string) => `Mebue ${code} wɔ wo fon so…`,
      copiedNumber: "Mayɛ nɔma no copy: fa hyɛ mu bere a MTN bisa.",
      computer: "Yei bue wo fon dialer, enti ɛyɛ adwuma wɔ fon so nko ara. Sɛ wowɔ kɔmputa so a, bue site yi wɔ wo Android fon so, anaa frɛ code no wɔ wo fon so.",
      confirm: { title: "Mesrɛ wo, si so dua", pinNote: "Mɛgyina PIN no so ama wo. Wo ara na wobɛkyerɛw wo PIN wɔ MTN screen no so.", send: "Soma", pay: "Tua", buy: "Tɔ", cancel: "Gyae", network: "Network", fee: "Ka a wotua", feeShown: (net: string) => `${net} bɛkyerɛ ansa na woakyerɛw wo PIN`, repeat: (min: number) => `Wofii saa tua koro yi ase simma ${min} a atwam. Hwɛ sɛ ɛnkɔɔ dada ansa na woasan asoma.`, checkBill: "Hwɛ deɛ mekenkanee firi bill no so ansa na woatua." },
      native: {
        asking: (code: string) => `Merebisa MTN (${code})…`,
        filling: "Meretumi MTN menu no ma wo…",
        pin: "MTN rebisa wo PIN. Kyerɛw wɔ MTN screen no so na ama kwan. Minhu wo PIN da.",
        result: "MTN se:",
        lost: "Mantumi anni MTN menu no akyi. Yɛ sɛ wo ara kɔ so wɔ MTN screen no so.",
        menusOff: (code: string) => `Mabue ${code} ama wo ara ayɛ. Sɛ wopɛ sɛ metumi MTN menu no ma wo daakye a, bue “Voice Finance: fill in MTN menus” wɔ Accessibility mu.`,
        turnOn: "Bue menu tumi",
        noPermission: "Ma Voice Finance kwan ma ɛnfrɛ, na atumi afrɛ MTN ama wo.",
        failed: "MTN annye so. San hwehwɛ bio, anaa bue no wo ara.",
        spokenResult: (text: string) => `MTN se: ${text}`,
        sayChoice: "Ka deɛ wopɛ: fon no akenkan MTN nneɛma no denam so na ɛretie.",
        guided: { choose: "Ɛwhea? Ka nɔma no anaa ne nsɛm.", again: "Mante aseɛ. Yɛ sɛ ka bio.", tapIt: "Yɛ sɛ mia so wo ara wɔ MTN screen no so.", answer: "Ɛdeɛn na menkyerɛw? Ka no nɔma biara.", chooseShort: "Ka deɛ wopɛ. Anaa ka sɛ: kenkan." },
        getApp: "Gye Voice Finance Android app no: ɛfrɛ na ɛtumi MTN menu no ankasa, kosi wo PIN so.",
        handoff: "Anammɔn yi yɛ wo dea: yɛ no wɔ MTN screen no so. Menkyerɛw one-time code, na mente Confirm a ɛtwa toɔ no.",
        carrierError: "MTN ampene, enti biribiara nkɔɔ. Merensan nhwehwɛ bio me ara:",
        pendingCheck: "MTN session no gyaee wɔ sika dodoɔ no akyi, enti ebia sika no kɔeɛ anaa ɛnkɔeɛ. Ansa na wobɛsan asoma bio, hwɛ *170# → My Wallet → My Approvals. Merensan nsoma bio me ara.",
        blocked: "Menyɛ eyi da (wo PIN sesa, profile upgrade, anaa bank a wode bɛka ho). Yɛ no wo ara wɔ *170# mu.",
        card: {
          title: "Voice Finance",
          working: "Meretumi MTN menu no…",
          chose: "Mapaw: {x}",
          number: "Makyerɛw nɔma no",
          amount: "Makyerɛw sika dodoɔ no",
          reference: "Makyerɛw nkyerɛkyerɛmu no",
          pinBefore: "MTN kyerɛ:",
          pinAfter: "Sɛ ɛteɛ a, kyerɛw wo PIN. Sɛ ɛnteɛ a, mia Cancel. Minhu wo PIN da, na menkyerɛw nso.",
          result: "MTN se:",
          lost: "Mantumi anni MTN menu no akyi. Yɛ sɛ wo ara kɔ so wɔ MTN screen no so.",
          failed: "MTN ampene. Biribiara nkɔɔ.",
          pendingCheck: "MTN session no gyaee wɔ sika dodoɔ no akyi. Ebia sika no kɔeɛ anaa ɛnkɔeɛ. Ansa na wobɛsan asoma bio, hwɛ *170# → My Wallet → My Approvals. Merensan nsoma bio me ara.",
          handoff: "Yɛ anammɔn yi wo ara wɔ MTN screen no so.",
          close: "To mu",
        },
      },
    },
    plain: {
      title: "Mesrɛ wo, si so dua",
      sentence: (amount: string, name: string, ending: string, network: string, bank: boolean) =>
        bank ? `Memfa ${amount} nkɔma ${name}, akawnt a n'awieeɛ yɛ ${ending} wɔ ${network}?` : `Memfa ${amount} nkɔma ${name}, nɔma a n'awieeɛ yɛ ${ending}, wɔ ${network} Mobile Money so?`,
      costs: (from: string, fee: string, total: string) => `Ɛfiri ${from}. Ka ${fee}, ne nyinaa ${total}.`,
      reference: (note: string) => `Nkyerɛkyerɛmu: “${note}”.`,
      pin: "Wo network bɛbisa wo PIN wɔ wo fon so. Menhunu da.",
      send: (name: string) => `Fa kɔma ${name}`,
      details: "Kyerɛ nsɛm no nyinaa",
      sayYesNo: "Ka anaa kyerɛw aane anaa daabi, anaa mia so.",
      box: "Aane, daabi, anaa sika dodoɔ foforɔ",
      notes: ["Aduane", "Lɔre ka", "Sukuu ka", "Dan ka", "Akyɛdeɛ"],
      skip: "Gyae",
      noteBox: "Kyerɛw nkyerɛkyerɛmu no",
    },
    changeAmount: "Sesa sika dodoɔ",
    changedNotice: "Nsɛm no asesa. Hwɛ bio na si so dua.",
    approvalTitle: "Pene so wɔ provider no hɔ",
    approvalDemo: "Demo: provider prompt a ɛnyɛ ankasa",
    approvalBody: (provider: string, total: string, name: string) =>
      `${provider} bɛbisa wo sɛ pene ${total} a ɛrekɔ ${name} hɔ so wɔ wo fon so.`,
    neverShared: "App yi nhunu, ntie, na ɛnkora wo PIN da. Microphone no adum.",
    simulateApprove: "Yɛ sɛ worepene so",
    simulateDecline: "Yɛ sɛ wopo",
    approvalOnPhone: "Wɔ wo fon so",
    checkApproved: "Mapene so",
    notApprovedYet: "Wonpenee so ɛ. Pene so wɔ wo fon so, na mia \"Mapene so\".",
    cancelPayment: "Twa sika no mu",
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

/** Twi with a native speaker's corrections applied (`npm run twi:check`; see docs/twi-review/). */
export const STRINGS: Record<Language, Strings> = { en, tw: applyReview(tw, TW_REVIEW) };
/** The Twi drafts as written, before review (for the review pack). */
export const TWI_DRAFT: Strings = tw;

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
const PERIOD_EN = { day: "a day", week: "a week", month: "a month" } as const;
const PERIOD_TW = { day: "da biara", week: "nnawɔtwe biara", month: "bosome biara" } as const;

/** Replies to everyday chat. Plain and short; every one says what to try next. */
function smallTalkText(topic: SmallTalkTopic, en: boolean, vary: (options: readonly string[]) => string): string {
  switch (topic) {
    case "greeting":
      return en
        ? vary([
            "Hello! I'm here to help with your money. You can say things like “Send Ama 20 cedis”, “Check my airtime” or “Show my balance”. What would you like to do?",
            "Hi again! What can I do for you?",
            "Hello! Ready when you are. Send money, check airtime, buy data: just say it.",
          ])
        : "Agoo, akwaaba! Mewɔ ha sɛ mɛboa wo wɔ wo sika ho. Wobɛtumi aka sɛ “Fa sidi 20 kɔma Ama”, “Hwɛ me credit” anaa “Kyerɛ me sika dodoɔ”. Dɛn na wopɛ sɛ yɛyɛ?";
    case "how_are_you":
      return en
        ? vary(["I'm doing well, thank you for asking! How can I help with your money today?", "Still doing great, thanks! What do you need?", "All good here. And you? Tell me what you'd like to do."])
        : "Me ho yɛ, meda wo ase sɛ wobisaeɛ! Ɛnnɛ, dɛn na menyɛ mmoa wo wɔ wo sika ho?";
    case "thanks":
      return en ? vary(["You're welcome! Anything else I can do for you?", "Anytime!", "My pleasure. I'm here if you need anything else."]) : "Ɛnna ase! Biribi foforɔ wɔ hɔ a menyɛ mma wo?";
    case "identity":
      return en
        ? "I'm Voice Finance, your money assistant. I'm a computer program, not a person. I get payments and MoMo menus ready from what you type or say, in English or Twi. You always approve on your own phone, and I never see your PIN."
        : "Me ne Voice Finance, wo sika ho boafoɔ. Meyɛ kɔmputa dwumadie, ɛnyɛ onipa. Mesiesie sika soma ne MoMo menu firi deɛ wokyerɛw anaa wokaeɛ mu, Borɔfo anaa Twi mu. Wo ara na wopene so wɔ wo fon so, na menhu wo PIN da.";
    case "goodbye":
      return en ? "Goodbye! Come back any time you need to send money or check something." : "Nante yie! San bra berɛ biara a wopɛ sɛ wosoma sika anaa wohwɛ biribi.";
    case "frustrated":
      return en
        ? "Sorry about that. I understand short, direct requests best. Try one of these: “Send Ama 20 cedis”, “Send 50 to 024 123 4567”, “Check my airtime”, “Buy data”, or tap a suggestion below."
        : "Kafra. Mete nkyerɛkyerɛ tiawa a ɛda adi no ase yie. Sɔ yeinom mu baako hwɛ: “Fa sidi 20 kɔma Ama”, “Fa 50 kɔma 024 123 4567”, “Hwɛ me credit”, “Tɔ data”, anaa mia nea ɛwɔ aseɛ ha no baako.";
    case "okay":
      return en ? vary(["Okay. Tell me when you're ready, for example “Send Ama 20 cedis”.", "Alright. I'm listening.", "Sure. What next?"]) : "Yoo. Ka kyerɛ me berɛ a woasiesie wo ho, sɛ nhwɛsoɔ “Fa sidi 20 kɔma Ama”.";
    case "capabilities":
      return en ? "Ask me to send money, check your airtime or buy data." : "Ka sɛ mensoma sika, menhwɛ wo credit anaa mentɔ data.";
  }
}

/**
 * The words for one reply. n (0 the first time) lets a repeat of the same kind of reply be
 * worded differently, so the assistant doesn't sound the same every time. English only for
 * now: the Twi wording stays the one being reviewed.
 */
/** "2027-03-31" → "31 March 2027" (English) or "March 31, 2027" written plainly for Twi replies. */
function dateWords(isoDate: string, en: boolean): string {
  const d = new Date(`${isoDate}T12:00:00Z`);
  const month = d.toLocaleString("en-GB", { month: "long", timeZone: "UTC" });
  return en ? `${d.getUTCDate()} ${month} ${d.getUTCFullYear()}` : `${month} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}
const pesewasAbs = (n: number) => Math.abs(n) as Pesewas;

/** The Please-confirm words for a menu payment (send, bill or airtime). */
function ussdConfirmText(message: Extract<AssistantMessage, { kind: "ussd_confirm" }>, en: boolean, n: number): string {
  const vary = (options: readonly string[]) => options[n % options.length]!;
  const send = message.handoff.send;
  const bill = message.handoff.bill;
  const airtime = message.handoff.airtime;
  if (airtime) {
    const who = airtime.national ? `${airtime.national.slice(0, 3)} ${airtime.national.slice(3, 6)} ${airtime.national.slice(6)}` : null;
    return en
      ? `Please confirm: buy ${formatCedis(airtime.amount)} airtime for ${who ?? "your own number"}, with your MTN MoMo. Say yes or no. I'll stop at the PIN for you.`
      : `Mesrɛ wo si so dua: tɔ credit ${formatCedis(airtime.amount)} ma ${who ?? "wo ankasa wo nɔma"}, fa wo MTN MoMo so. Ka aane anaa daabi. Mɛgyina PIN no so ama wo.`;
  }
  if (!send && bill) {
    const biller = bill.biller ?? (en ? "the" : "");
    const parts = [bill.account ? (en ? `number ${bill.account}` : `nɔma ${bill.account}`) : null, bill.amount !== null ? formatCedis(bill.amount) : null].filter(Boolean).join(", ");
    return en
      ? `Please check: pay ${biller} bill${parts ? `, ${parts}` : ""}. Is that right? Say yes or no. I'll stop at the PIN for you.`
      : `Mesrɛ wo hwɛ: tua ${biller} bill${parts ? `, ${parts}` : ""}. Ɛteɛ anaa? Ka aane anaa daabi. Mɛgyina PIN no so ama wo.`;
  }
  if (!send) return "";
  const number = `${send.national.slice(0, 3)} ${send.national.slice(3, 6)} ${send.national.slice(6)}`;
  return en
    ? (() => {
        const what = `${formatCedis(send.amount)} to ${number}${send.reference ? `, reference “${send.reference}”` : ""}`;
        return vary([
          `Please confirm: send ${what}, with your MTN MoMo. Say yes or no. I'll stop at the PIN for you.`,
          `Just to be sure: ${what}, from your MTN MoMo. Shall I go ahead? Say yes or no. I'll stop at the PIN.`,
          `Got it: ${what} with MTN MoMo. Is that right? Say yes or no, and I'll stop at the PIN for you.`,
        ]);
      })()
    : `Mesrɛ wo si so dua: de ${formatCedis(send.amount)} kɔma ${number}${send.reference ? `, nkyerɛkyerɛmu “${send.reference}”` : ""}, fa wo MTN MoMo so. Ka aane anaa daabi. Mɛgyina PIN no so ama wo.`;
}

export function assistantText(message: AssistantMessage, language: Language, n = 0): string {
  // Written for MTN; a hand-off on Telecel or AT reads with that network's name and code.
  const network = message.kind === "ussd" || message.kind === "ussd_confirm" ? message.handoff.network : message.kind === "only_transfers" ? message.network : undefined;
  return forNetwork(replyText(message, language, n), network);
}

function replyText(message: AssistantMessage, language: Language, n: number): string {
  const en = language === "en";
  const vary = (options: readonly string[]) => options[n % options.length]!;
  switch (message.kind) {
    case "clarify_recipient":
      return en
        ? `I found ${message.count} contacts called ${message.name}. Which one?`
        : `Mahu nnipa ${message.count} a wɔfrɛ wɔn ${message.name}. Hwan na wopɛ?`;
    case "confirm_summary":
      return en
        ? `Send ${formatCedis(message.amount)} to ${message.recipientName} on ${message.network}? The fee is ${formatCedis(message.fee)}.${message.cheapestFrom ? ` From ${message.cheapestFrom}, the cheapest account, as you asked.` : ""}`
        : `Memfa ${formatCedis(message.amount)} nkɔma ${message.recipientName} wɔ ${message.network} so? Ka no yɛ ${formatCedis(message.fee)}.${message.cheapestFrom ? ` Efi ${message.cheapestFrom}, akawnt a ne ka sua koraa, sɛdeɛ wobisaeɛ no.` : ""}`;
    case "risk_warning":
      return en
        ? "Stop and check: this payment could be a scam. Read the warning on screen before you decide. It's not proof, and the choice is yours."
        : "Gyina na hwɛ: ebia tua yi yɛ nnaadaa. Kenkan kɔkɔbɔ a ɛwɔ screen no so ansa na woasi gyinaeɛ. Ɛnyɛ adanseɛ, na gyinaeɛ no yɛ wo dea.";
    case "scam_reported":
      return en
        ? message.stopped
          ? "Thank you. I've stopped the payment, so nothing was sent, and kept a report for review."
          : "Thank you. I've kept a report for review."
        : message.stopped
          ? "Meda wo ase. Mesiw tua no kwan, enti sika biara ankɔ, na makora amanneɛbɔ no ama nhwehwɛmu."
          : "Meda wo ase. Makora amanneɛbɔ no ama nhwehwɛmu.";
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
        ? message.total > message.amount
          ? `Done. ${formatCedis(message.amount)} sent to ${message.recipientName} (${formatCedis(message.total)} with the fee). The provider has confirmed it.`
          : `Done. ${formatCedis(message.amount)} sent to ${message.recipientName}. The provider has confirmed it.`
        : message.total > message.amount
          ? `Ɛkɔɔ yie. Wɔde ${formatCedis(message.amount)} akɔma ${message.recipientName} (${formatCedis(message.total)} ka fee no ho). Provider no asi so dua.`
          : `Ɛkɔɔ yie. Wɔde ${formatCedis(message.amount)} akɔma ${message.recipientName}. Provider no asi so dua.`;
    case "not_available_yet": {
      // Shown in real mode only, where payments go to mobile money numbers.
      const can = en ? "I can send money to a person's mobile money number." : "Metumi de sika akɔma obi wɔ ne mobile money nɔma so.";
      const why = en
        ? message.feature === "bills"
          ? "Paying bills, airtime and data isn't available yet: it needs a billing partner."
          : message.feature === "cash"
            ? "Cash deposits and withdrawals with agents aren't available yet: they need the agent network."
            : message.feature === "bank"
              ? "Sending to bank accounts isn't available yet: the payment connection pays mobile money numbers only."
              : "Automatic rules that move money by themselves need a payment partner (your network doesn't share your balance with this app). What works now: reminders. Try “Remind me to send 500 cedis to my landlord on the 1st of every month”."
        : message.feature === "bills"
          ? "Bills, airtime ne data tua nnya mmaeɛ: ɛhia ɔfekuo a ɔboa wɔ bills tua mu."
          : message.feature === "cash"
            ? "Sika a wode bɛto mu anaa wobɛyi afiri agents nkyɛn nnya mmaeɛ: ɛhia agents nkitahodie no."
            : message.feature === "bank"
              ? "Sika a wode bɛkɔ bank akawnt mu nnya mmaeɛ: seesei yɛtumi de sika kɔ mobile money nɔma so nko ara."
              : "Mmara a ɛde sika kɔ ne ho hia sika soma ɔfekuo (wo network mma app yi nhunu wo sika). Deɛ ɛyɛ adwuma seesei: nkaeɛ. Sɔ “Kae me sɛ memfa sidi 500 mma me landlord bosome biara da 1”.";
      return `${why} ${can}`;
    }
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
      const bank = message.missing.includes("bank");
      const number = message.missing.includes("account_number");
      if (bank || number) {
        const what = en
          ? [message.missing.includes("amount") && "the amount", bank && "the bank (GCB, Ecobank, CalBank, Fidelity or Stanbic)", number && "the account number"].filter(Boolean).join(" and ")
          : [message.missing.includes("amount") && "sika dodoɔ no", bank && "bank no (GCB, Ecobank, CalBank, Fidelity anaa Stanbic)", number && "account nɔma no"].filter(Boolean).join(" ne ");
        return en
          ? `For a bank transfer I need ${what}. For example: “Send 200 cedis to GCB account 1021300040506”.`
          : `Sɛ wode sika rekɔ bank mu a, mehia ${what}. Sɛ nhwɛsoɔ: “Fa sidi 200 kɔ GCB account 1021300040506”.`;
      }
      const amount = message.missing.includes("amount");
      const recipient = message.missing.includes("recipient");
      if (amount && recipient)
        return en
          ? vary(["Sure. How much, and to whom? For example: “Ama 20” or “50 cedis to 024 123 4567”.", "Okay. Who should get it, and how much?", "Happy to help. Tell me the name or number, and the amount."])
          : "Yoo. Sɛn, na hwan na wopɛ sɛ wode kɔma? Sɛ nhwɛsoɔ: “Ama 20” anaa “sidi 50 kɔma 024 123 4567”.";
      if (amount) return en ? vary(["How much should I send? Just type the amount, like “20”.", "And how much?", "What amount should I send?"]) : "Sɛn na memfa nkɔ? Kyerɛw sika dodoɔ no ara kwa, te sɛ “20”.";
      return en ? vary(["Who should I send it to? Just type their name or number.", "And who is it for? A name or a number is fine.", "Who should get it?"]) : "Hwan na memfa nkɔma no? Kyerɛw ne din anaa ne nɔma ara kwa.";
    }
    case "chat":
      return message.text;
    case "only_transfers":
      if (message.limited && message.network && message.network !== "mtn")
        return en
          ? `I can get a payment ready and open your ${networkName(message.network, true)} menu (${ussdCode("momo", message.network)}) with the number and amount to type. I can also open ${networkName(message.network)}'s data menu (${ussdCode("data", message.network)})${message.network === "at" ? " and balance (*504#)" : ""}. Try “Send 20 cedis to 024 123 4567” or “Buy data”. You type your PIN on ${networkName(message.network)}'s screen; I never see it. To change network, say “My network is MTN”.`
          : `Metumi asiesie sika soma na mabue wo ${networkName(message.network, true)} menu (${ussdCode("momo", message.network)}) a nɔma ne sika dodoɔ a wobɛkyerɛw wɔ so. Metumi nso abue ${networkName(message.network)} data menu (${ussdCode("data", message.network)}). Sɛ nhwɛsoɔ: “Fa sidi 20 kɔma 024 123 4567”. Wobɛkyerɛw wo PIN wɔ ${networkName(message.network)} screen no so; menhu da.`;
      if (message.limited)
        return en
          ? "I can get a payment ready and open your MTN MoMo menu (*170#) with the number and amount to type. I can also open MTN's menus to check your airtime (*124#), buy data (*138#) or Mashup (*567#). Try “Send 20 cedis to 024 123 4567” or “Check my airtime”. You type your PIN on MTN's screen; I never see it."
          : "Metumi asiesie sika soma na mabue wo MTN MoMo menu (*170#) a nɔma ne sika dodoɔ a wobɛkyerɛw wɔ so. Metumi nso abue MTN menu ahwɛ wo credit (*124#), atɔ data (*138#) anaa Mashup (*567#). Sɛ nhwɛsoɔ: “Fa sidi 20 kɔma 024 123 4567” anaa “Hwɛ me credit”. Wobɛkyerɛw wo PIN wɔ MTN screen no so; menhu da.";
      return en
        ? "By typing, I can send money, buy airtime and data, pay bills, withdraw or deposit cash at an agent, draft an automatic rule, and check balances for now. Other tasks are on the Home screen."
        : "Seesei de, sɛ wokyerɛw a, metumi asoma sika, atɔ airtime ne data, atua ka, ayi anaa de sika agu mu wɔ agent hɔ, yɛ mmara a ɛyɛ ne ho adwuma ho draft, na mahwɛ wo sika dodoɔ. Nneɛma foforɔ wɔ Home so.";
    case "small_talk": {
      const text = smallTalkText(message.topic, en, vary);
      if (!message.name) return text;
      // "Hello! …" → "Hello, Ama! …"; "You're welcome! …" → "You're welcome, Ama! …"
      const named = text.replace(/^([^!.?]+)([!.?])/, `$1, ${message.name}$2`);
      return named;
    }
    case "plan":
      return en
        ? `I'll do these one at a time, and you'll approve each one on its own: ${message.items.map((item, i) => `${i + 1}. ${requestText(item, true)}`).join(" ")}`
        : `Mɛyɛ yeinom baako baako, na wobɛpene so baako biara ho: ${message.items.map((item, i) => `${i + 1}. ${requestText(item, false)}`).join(" ")}`;
    case "cash_handoff":
      return en
        ? `Let's finish this on the Cash screen: ${requestText(message.item, true)}. Choose an authorised agent there; cash only changes hands after your provider confirms. Tap “Open Cash”.`
        : `Ma yɛnwie yei wɔ Cash screen no so: ${requestText(message.item, false)}. Paw agent a wɔama no tumi wɔ hɔ; sika nsesa nsa kɔsi sɛ wo provider bɛsi so dua. Mia “Bue Cash”.`;
    case "rule_handoff": {
      const r = message.rule;
      const keep = r.keep === null ? null : formatCedis(r.keep);
      const said = en
        ? [keep && r.sourceName ? `keep at most ${keep} in ${r.sourceName}` : keep ? `keep at most ${keep}` : r.sourceName ? `a limit on ${r.sourceName}` : null,
           r.destinationName ? `move the extra to ${r.destinationName}` : null,
           r.dailyLimit !== null ? `up to ${formatCedis(r.dailyLimit)} a day` : null]
        : [keep && r.sourceName ? `kora ${keep} pɛ wɔ ${r.sourceName} mu` : keep ? `kora ${keep} pɛ` : r.sourceName ? `anohyeto wɔ ${r.sourceName} so` : null,
           r.destinationName ? `fa nea ɛboro so kɔ ${r.destinationName}` : null,
           r.dailyLimit !== null ? `kɔsi ${formatCedis(r.dailyLimit)} da biara` : null];
      const parts = said.filter((p): p is string => p !== null).join(", ");
      return en
        ? `I've drafted a rule${parts ? `: ${parts}` : ""}. It isn't saved or switched on. Review it, fill in anything missing, and turn it on yourself; your provider asks for its own approval. Tap “Review the rule”.`
        : `Mayɛ mmara bi ho draft${parts ? `: ${parts}` : ""}. Yɛmfaa no nsiei na yɛnsɔɔ no. Hwɛ mu, fa deɛ aka ka ho, na wo ara sɔ; wo provider bɛbisa ne pene. Mia “Hwɛ mmara no”.`;
    }
    case "rule_control": {
      const c = message.control;
      const which = c.accountName ? (en ? `your ${c.accountName} rule` : `wo ${c.accountName} mmara no`) : en ? "your rule" : "wo mmara no";
      const keep = c.changes?.keep != null ? formatCedis(c.changes.keep) : null;
      switch (c.action) {
        case "pause":
          return en
            ? `I'll find ${which} so you can pause it. Nothing changes until you tap “Pause” there. Tap “Open Smart rules”.`
            : `Mɛhwehwɛ ${which} na woatumi agyae no kakra. Biribiara nsesa kɔsi sɛ wobɛmia “Gyae kakra” wɔ hɔ. Mia “Bue mmara”.`;
        case "resume":
          return en
            ? `I'll find ${which} so you can turn it back on. Money only moves again after you tap “Turn back on”, within the limits you set. Tap “Open Smart rules”.`
            : `Mɛhwehwɛ ${which} na woasan asɔ no. Sika bɛkɔ bio wɔ wo anohyeto mu bere a woamia “San sɔ” no nkutoo. Mia “Bue mmara”.`;
        case "stop_all":
          return en
            ? "I can pause every automatic rule. Tap “Open Smart rules” and confirm there; no automatic transfers run while they're paused."
            : "Metumi agyae wo mmara nyinaa kakra. Mia “Bue mmara” na si so dua wɔ hɔ; sika biara nkɔ ankasa bere a wɔagyae no.";
        case "change":
          return en
            ? `I'll open ${which} for changes${keep ? `, with ${keep} as the most to keep` : ""}. It isn't saved until you save it, and your provider may ask you to approve again. Tap “Open Smart rules”.`
            : `Mɛbue ${which} ama nsesaeɛ${keep ? `, na ${keep} ne nea wobɛkora pɛ` : ""}. Yɛmfa nsie kɔsi sɛ wo ara bɛkora, na wo provider bɛtumi abisa wo pene bio. Mia “Bue mmara”.`;
      }
      return "";
    }
    case "safety_handoff":
      return en
        ? "I'm sorry that happened. On the Safety screen you can report it and pause sending money. Tap “Open Safety”. If money was already sent, also call your network or bank."
        : "Kafra sɛ ɛbaa saa. Wɔ Ahobammɔ screen no so, wobɛtumi abɔ ho amanneɛ na woasisi sika soma. Mia “Bue Ahobammɔ”. Sɛ sika no akɔ dada a, frɛ wo network anaa bank nso.";
    case "dispute_handoff":
      return en
        ? "I'm sorry. A payment can't be taken back in this app: only your network or bank can try to recover it, so call them soon with the payment's reference from Activity. You can also report it on the Safety screen. Tap “Open Safety”."
        : "Kafra. App yi ntumi nsan mfa sika a woasoma mma: wo network anaa bank nko ara na ɛbɛtumi abɔ mmɔden de asan aba, enti frɛ wɔn ntɛm na fa reference a ɛwɔ Activity so ka ho. Wobɛtumi nso abɔ ho amanneɛ wɔ Ahobammɔ screen no so. Mia “Bue Ahobammɔ”.";
    case "insight_answer":
      return message.text;
    case "ask_reference":
      return en
        ? "One question: what should the reference say? For example “transport” or “school fees”. Or tap Skip."
        : "Asɛmmisa baako: dɛn na nkyerɛkyerɛmu no nka? Sɛ nhwɛsoɔ “lɔre ka” anaa “sukuu ka”. Anaa mia Gyae.";
    case "reference_unclear":
      return en ? "Please give the reference in a few words, without numbers. Or tap Skip." : "Mesrɛ wo, ka nkyerɛkyerɛmu no wɔ nsɛm kakra mu, a nɔma nnim. Anaa mia Gyae.";
    case "tick_first":
      return en
        ? "There's a serious warning on this payment. Please read it and tick the box under it first, then say yes or tap Send."
        : "Kɔkɔbɔ kɛseɛ bi wɔ sika soma yi ho. Mesrɛ wo, kenkan na fa nsɛnkyerɛnne hyɛ adaka a ɛwɔ aseɛ hɔ no mu kane, ansa na woaka aane anaa woamia Soma.";
    case "ussd": {
      const h = message.handoff;
      const net = h.network ?? "mtn";
      const pin = en ? " You type your PIN on MTN's screen; I never see it." : " Wobɛkyerɛw wo PIN wɔ MTN screen no so; menhu da.";
      const billFor = h.bill?.biller ? h.bill.biller : en ? "the bill" : "ka no";
      if (h.bank) {
        const b = h.bank;
        if (b.transfer)
          return en
            ? `I'll open ${b.name}'s menu (${h.code}) to send ${formatCedis(b.transfer.amount)} to ${b.transfer.toBank} account ${b.transfer.account}. Choose a transfer to another bank, and type the details shown on the card. You type your PIN on ${b.name}'s screen; I never see it.`
            : `Mɛbue ${b.name} menu (${h.code}) na wode ${formatCedis(b.transfer.amount)} akɔ ${b.transfer.toBank} account ${b.transfer.account}. Paw sika a ɛkɔ bank foforɔ so, na kyerɛw nsɛm a ɛwɔ card no so. Wobɛkyerɛw wo PIN wɔ ${b.name} screen no so; menhu da.`;
        return en ? `Tap “Open ${h.code}” for ${b.name}'s menu, and choose the balance option. You type your PIN on ${b.name}'s screen.` : `Mia “Bue ${h.code}” ma ${b.name} menu, na paw balance. Wobɛkyerɛw wo PIN wɔ ${b.name} screen no so.`;
      }
      if (h.purpose === "bill") {
        const steps =
          net === "mtn"
            ? en ? `choose “MoMo Pay & Pay Bill”, then “Pay Bill”, then ${billFor}, and follow MTN's prompts` : `paw “MoMo Pay & Pay Bill”, afei “Pay Bill”, afei ${billFor}, na di MTN nkyerɛkyerɛ akyi`
            : net === "telecel"
              ? en ? `choose “Make Payments”, then “Pay Bill”, then ${billFor} if it's listed, and follow the prompts` : `paw “Make Payments”, afei “Pay Bill”, afei ${billFor} sɛ ɛwɔ hɔ a, na di nkyerɛkyerɛ no akyi`
              : en ? "follow the menu to pay bills" : "di menu no akyi na tua ka no";
        return en ? `To pay ${billFor}, tap “Open ${h.code}”, ${steps}.${pin}` : `Sɛ wobɛtua ${billFor} a, mia “Bue ${h.code}”, ${steps}.${pin}`;
      }
      // Inside the Android app the phone dials and fills in the menu itself (MTN): no "tap".
      if (inNativeApp() && net !== "mtn" && h.purpose === "send" && h.send) {
        const number = `${h.send.national.slice(0, 3)} ${h.send.national.slice(3, 6)} ${h.send.national.slice(6)}`;
        return en
          ? `I'm opening your MTN MoMo menu (${h.code}). Send ${formatCedis(h.send.amount)} to ${number}: the details are on the card.${pin}`
          : `Merebue wo MTN MoMo menu (${h.code}). Fa ${formatCedis(h.send.amount)} kɔma ${number}: nsɛm no wɔ card no so.${pin}`;
      }
      if (inNativeApp()) {
        if (h.purpose === "send" && h.send) {
          const number = `${h.send.national.slice(0, 3)} ${h.send.national.slice(3, 6)} ${h.send.national.slice(6)}`;
          const ref = h.send.reference;
          return en
            ? `Sending ${formatCedis(h.send.amount)} to ${number}${ref ? `, reference “${ref}”` : ""}. I'm opening your MTN MoMo menu and filling it in.${pin}`
            : `Merede ${formatCedis(h.send.amount)} akɔma ${number}${ref ? `, nkyerɛkyerɛmu “${ref}”` : ""}. Merebue wo MTN MoMo menu na meretumi mu ama wo.${pin}`;
        }
        switch (h.purpose) {
          case "balance":
            return en ? `I'm opening your MTN MoMo menu to check your balance.${pin}` : `Merebue wo MTN MoMo menu na mahwɛ wo sika.${pin}`;
          case "airtime_balance":
            return en ? "Checking your airtime with MTN…" : "Merehwɛ wo credit dodoɔ wɔ MTN hɔ…";
          case "data":
            return en ? `Opening ${h.code} for MTN's data bundles.` : `Merebue ${h.code} ma MTN data bundles.`;
          case "mashup":
            return en ? "Opening *567# for MTN Mashup." : "Merebue *567# ma MTN Mashup.";
          default:
            return en ? `I can't do that inside the app yet, but your MTN MoMo menu can. Opening *170#.${pin}` : `Mintumi nyɛ saa wɔ app yi mu nnya, nanso wo MTN MoMo menu betumi. Merebue *170#.${pin}`;
        }
      }
      if (h.purpose === "send" && h.send) {
        const number = `${h.send.national.slice(0, 3)} ${h.send.national.slice(3, 6)} ${h.send.national.slice(6)}`;
        const ref = h.send.reference;
        return en
          ? `I'll open your MTN MoMo menu to send ${formatCedis(h.send.amount)} to ${number}${ref ? `, reference “${ref}”` : ""}. Tap “Open ${h.code}”, ${net === "telecel" ? "choose Send Money, then Telecel Cash User" : net === "at" ? "follow the menu to send money" : "choose Transfer Money, then MoMo User"}, and type the number, the amount and the reference.${pin}`
          : `Mɛbue wo MTN MoMo menu na wode ${formatCedis(h.send.amount)} akɔma ${number}${ref ? `, nkyerɛkyerɛmu “${ref}”` : ""}. Mia “Bue ${h.code}”, ${net === "telecel" ? "paw Send Money, na afei Telecel Cash User" : net === "at" ? "di menu no akyi kɔsoma sika" : "paw Transfer Money, na afei MoMo User"}, na kyerɛw nɔma no, sika dodoɔ ne nkyerɛkyerɛmu no.${pin}`;
      }
      switch (h.purpose) {
        case "balance":
          return en ? `Your balance is in your MTN MoMo menu. Tap “Open *170#” and follow MTN's prompts.${pin}` : `Wo sika wɔ wo MTN MoMo menu mu. Mia “Bue *170#” na di MTN nkyerɛkyerɛ akyi.${pin}`;
        case "loan":
          return net === "mtn"
            ? en
              ? `Tap “Open ${h.code}”, then choose Financial Services, then Loans, and pick QwikLoan, XpressLoan or Ahomka. MTN decides if you qualify; check the fee and the repayment date before you confirm with your PIN.`
              : `Mia “Bue ${h.code}”, afei paw Financial Services, afei Loans, na paw QwikLoan, XpressLoan anaa Ahomka. MTN na ɔhwɛ sɛ wofata; hwɛ ka no ne da a wobɛtua ansa na woakyerɛw wo PIN.`
            : en
              ? `Tap “Open ${h.code}” and look for the loan option in the menu (AT doesn't publish the steps). Check the interest and repayment date before you confirm with your PIN.`
              : `Mia “Bue ${h.code}” na hwehwɛ loan wɔ menu no mu (AT mfaa anammɔn no nto dwa). Hwɛ nsiho ne da a wobɛtua ansa na woakyerɛw wo PIN.`;
        case "cash_out":
          return en
            ? `To cash out${h.cash?.amount ? ` ${formatCedis(h.cash.amount)}` : ""}, go to an authorised MTN MoMo agent. Approve only on your own phone, for only the amount you asked for, and wait for MTN's own message before you leave. The steps are on the card.`
            : `Sɛ wobɛyi${h.cash?.amount ? ` ${formatCedis(h.cash.amount)}` : ""} a, kɔ MTN MoMo agent a wɔama no tumi. Pene so wɔ wo ankasa fon so nko ara, sika dodoɔ a wobisaeɛ no nko ara, na twɛn MTN ankasa nkra ansa na woafi hɔ. Anammɔn no wɔ card no so.`;
        case "cash_in":
          return en
            ? `To deposit${h.cash?.amount ? ` ${formatCedis(h.cash.amount)}` : ""}, give the cash and your number to an authorised MTN MoMo agent, check the number they type, and wait for MTN's own message. You don't need your PIN to receive.`
            : `Sɛ wobɛde${h.cash?.amount ? ` ${formatCedis(h.cash.amount)}` : ""} agu mu a, ma MTN MoMo agent a wɔama no tumi sika no ne wo nɔma, hwɛ nɔma a ɔkyerɛw no, na twɛn MTN ankasa nkra. Wonhia PIN sɛ wobɛgye sika.`;
        case "airtime_balance":
          return en ? `Tap “Open ${h.code}”. MTN shows your airtime balance on your screen.` : `Mia “Bue ${h.code}”. MTN bɛkyerɛ wo credit dodoɔ wɔ wo screen so.`;
        case "data":
          return en ? `Tap “Open ${h.code}” for MTN's data bundles, and follow the prompts.` : `Mia “Bue ${h.code}” na woahu MTN data bundles, na di nkyerɛkyerɛ no akyi.`;
        case "mashup":
          return en ? "Tap “Open *567#” for MTN Mashup, and follow the prompts." : "Mia “Bue *567#” ma MTN Mashup, na di nkyerɛkyerɛ no akyi.";
        default:
          return en
            ? `I can't do that inside the app yet, but your MTN MoMo menu can. Tap “Open *170#” and follow MTN's prompts.${pin}`
            : `Mentumi nyɛ saa wɔ app yi mu nnya, nanso wo MTN MoMo menu tumi yɛ. Mia “Bue *170#” na di MTN nkyerɛkyerɛ akyi.${pin}`;
      }
    }
    case "ussd_confirm": {
      const again = message.handoff.repeatOf;
      const warn = again === undefined ? "" : en ? `Careful: you started this same payment ${again} minute${again === 1 ? "" : "s"} ago. Check it didn't already go through before you say yes. ` : `Hwɛ yie: wofii saa tua koro yi ase simma ${again} a atwam. Hwɛ sɛ ɛnkɔɔ dada ansa na woaka aane. `;
      return warn + ussdConfirmText(message, en, n);
    }
    case "ussd_confirm_again":
      return en ? "Say yes to send, or no to cancel." : "Ka aane na yɛasoma, anaa daabi na yɛagyae.";
    case "ussd_cancelled":
      return en ? vary(["Cancelled. Nothing was sent.", "Okay, I've stopped. No money moved.", "No problem, it's cancelled. Nothing left your wallet."]) : "Yɛagyae. Biribiara nkɔɔ.";
    case "contact_not_found":
      return en
        ? `I couldn't find ${message.name} in your phone's contacts. Say their number, like “Send 20 cedis to 024 123 4567”.`
        : `Mannhu ${message.name} wɔ wo fon contacts mu. Ka ne nɔma, sɛ “Fa sidi 20 kɔma 024 123 4567”.`;
    case "limit_set":
      return en
        ? `Done: no more than ${formatCedis(message.max)} ${PERIOD_EN[message.period]}. I'll stop any payment that would go over it. Say “my limits” to see them.`
        : `Ɛyɛ: ɛnnboro ${formatCedis(message.max)} ${PERIOD_TW[message.period]}. Mɛsi tua biara a ɛbɛboro so kwan. Ka “me limits” na woahu.`;
    case "call": {
      const n = message.national;
      const number = `${n.slice(0, 3)} ${n.slice(3, 6)} ${n.slice(6)}`;
      const who = message.name ? `${message.name} (${number})` : number;
      return en ? `Calling ${who}: your phone's dialer is open with the number. Press call when you're ready.` : `Merefrɛ ${who}: wo fon dialer abue a nɔma no wɔ so. Mia call berɛ a woasiesie wo ho.`;
    }
    case "wallet_recorded": {
      const net = message.network ? networkName(message.network, true) : "MoMo";
      const what = message.direction === "in" ? (en ? `received ${formatCedis(message.amount)}${message.counterparty ? ` from ${message.counterparty}` : ""}` : `wonya ${formatCedis(message.amount)}${message.counterparty ? ` firi ${message.counterparty}` : ""}`) : en ? `${formatCedis(message.amount)} out${message.counterparty ? ` to ${message.counterparty}` : ""}` : `${formatCedis(message.amount)} kɔeɛ${message.counterparty ? ` kɔɔ ${message.counterparty}` : ""}`;
      const bal = message.balance !== null ? (en ? ` Your ${net} balance after it: ${formatCedis(message.balance)}.` : ` Wo ${net} sika a aka: ${formatCedis(message.balance)}.`) : "";
      return en ? `Got it from ${net}'s message: ${what}.${bal} It's in Activity and your spending.` : `Mafa afiri ${net} nkra no mu: ${what}.${bal} Ɛwɔ Activity ne wo sika a woasɛe mu.`;
    }
    case "wallet_not_read":
      return message.reason === "duplicate"
        ? en ? "I already have that message, so I didn't count it twice." : "Mewɔ nkra no dada, enti mankan no mprenu."
        : message.reason === "unclear"
          ? en ? "I couldn't tell from that message whether money came in or went out, so I didn't record it." : "Mantumi anhu sɛ sika baeɛ anaa ɛkɔeɛ wɔ nkra no mu, enti manhyɛ no nsow."
          : en ? "I couldn't reach the server to record that. Please try again in a moment." : "Mantumi anyɛ saa seesei. Yɛ sɛ san sɔ bio.";
    case "momo_scam_check": {
      const why = (en
        ? { asks_send_back: "it asks you to send money back", no_transaction_id: "it has no transaction ID", no_balance: "it doesn't show your new balance", callback_number: "it asks you to call a phone number", urgent: "it rushes you", not_a_momo_message: "it doesn't read like a network message" }
        : { asks_send_back: "ɛka sɛ fa sika no san ma", no_transaction_id: "transaction ID nni mu", no_balance: "ɛnkyerɛ wo sika a aka", callback_number: "ɛka sɛ frɛ nɔma bi", urgent: "ɛrepere wo", not_a_momo_message: "ɛnte sɛ network nkra" }) as Record<string, string>;
      const reasons = message.signs.map((s) => why[s]).filter(Boolean).join(en ? ", " : ", ");
      const safe = en
        ? "Check your real balance in your MoMo menu (*170# → My Wallet → Check Balance). Never send money “back” yourself: if someone really sent it by mistake, they ask the network to reverse it."
        : "Hwɛ wo sika ankasa wɔ wo MoMo menu mu (*170# → My Wallet → Check Balance). Mfa sika nsan mma obi wo ara: sɛ obi mfomsoɔ so de sika baeɛ ampa a, ɔnka nkyerɛ network no na wɔsan nnye.";
      return message.likely
        ? en ? `This looks like a scam${reasons ? `: ${reasons}` : ""}. ${safe} I didn't record it as money received.` : `Eyi te sɛ nnaadaa${reasons ? `: ${reasons}` : ""}. ${safe} Manhyɛ no nsow sɛ sika baeɛ.`
        : en ? `I see no clear scam signs${reasons ? ` (but ${reasons})` : ""}. Still: ${safe}` : `Minhu nnaadaa nsɛnkyerɛnne pefee${reasons ? ` (nanso ${reasons})` : ""}. Nanso: ${safe}`;
    }
    case "balance_alert_set":
      return en
        ? `Done: I'll tell you when your MoMo balance goes below ${formatCedis(message.min)}, from your network's own messages.${message.linked ? "" : " Link your wallet first (Money tab) so I can see the balance."} Turn on alerts in Profile so it reaches this phone.`
        : `Ɛyɛ: mɛka akyerɛ wo sɛ wo MoMo sika so te kɔ ${formatCedis(message.min)} ase a, firi wo network nkra mu.${message.linked ? "" : " Fa wo wallet bata kane (Money tab) na mahu wo sika."} Bue alerts wɔ Profile mu.`;
    case "balance_alert_removed":
      return message.found ? (en ? "Removed your balance alert." : "Mayi wo balance alert no.") : en ? "You had no balance alert." : "Wonni balance alert biara.";
    case "balance_alert_show":
      return message.min === null
        ? en ? "You have no balance alert. Try “Tell me when my balance is below 20 cedis”." : "Wonni balance alert biara. Sɔ “Ka kyerɛ me sɛ me sika so te kɔ sidi 20 ase a”."
        : en ? `I'll tell you when your MoMo balance goes below ${formatCedis(message.min)}.` : `Mɛka akyerɛ wo sɛ wo MoMo sika so te kɔ ${formatCedis(message.min)} ase a.`;
    case "wallet_balance":
      return en
        ? `${message.items.map((i) => `${networkName(i.network, true)}: ${formatCedis(i.balance)}, from its message at ${new Date(i.asOf).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" })}`).join("; ")}. Money that moved after that message isn't counted yet. To check live, say “check my balance with MTN”.`
        : `${message.items.map((i) => `${networkName(i.network, true)}: ${formatCedis(i.balance)}, firi ne nkra a ɛbaa ${new Date(i.asOf).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" })}`).join("; ")}. Sɛ wopɛ sɛ wohwɛ seesei ara a, ka “hwɛ me sika wɔ MTN so”.`;
    case "repeat_none":
      return message.who
        ? en ? `I can't find an earlier send to ${message.who} to repeat. Say it in full, like “Send 20 cedis to 024 123 4567”.` : `Minhu soma a atwam a ɛkɔɔ ${message.who} hɔ. Ka no nyinaa, sɛ “Fa sidi 20 kɔma 024 123 4567”.`
        : en ? "There's no earlier send to repeat yet. Say it in full, like “Send 20 cedis to 024 123 4567”." : "Soma biara nni hɔ a mɛsan ayɛ. Ka no nyinaa, sɛ “Fa sidi 20 kɔma 024 123 4567”.";
    case "call_need_number":
      return en
        ? `I don't have a number for ${message.name}. Say it, like “Call 024 123 4567”, or save them as a recipient first.`
        : `Minni ${message.name} nɔma. Ka no, sɛ “Frɛ 024 123 4567”.`;
    case "call_choose":
      return en ? `I found ${message.people.join(", ")}. Which one? Say the full name, like “Call ${message.people[0]}”.` : `Mahu ${message.people.join(", ")}. Hwan? Ka ne din nyinaa, sɛ “Frɛ ${message.people[0]}”.`;
    case "goal_set": {
      const when = message.dueOn ? dateWords(message.dueOn, en) : null;
      const week = message.perWeek !== null ? (en ? ` That's about ${formatCedis(message.perWeek)} a week.` : ` Ɛbɛyɛ bɛyɛ ${formatCedis(message.perWeek)} dapɛn biara.`) : "";
      return en
        ? `${message.updated ? "Updated" : "Done"}: your “${message.name}” goal is ${formatCedis(message.target)}${when ? ` by ${when}` : ""}.${week} Keep the money where you save it; when you put some aside, tell me, like “I saved 50 for ${message.name.toLowerCase()}”. For a nudge, say “remind me every Friday to save for ${message.name.toLowerCase()}”.`
        : `Ɛyɛ: wo “${message.name}” botaeɛ yɛ ${formatCedis(message.target)}${when ? ` ansa na ${when} aduru` : ""}.${week} Fa sika no si baabi a wokora; sɛ wode bi si hɔ a, ka kyerɛ me, sɛ “Makora 50 ama ${message.name.toLowerCase()}”.`;
    }
    case "goal_progress": {
      const left = message.target - message.saved;
      const took = message.change < 0;
      const amount = formatCedis(pesewasAbs(message.change));
      if (left <= 0)
        return en
          ? `Well done! You've reached your “${message.name}” goal: ${formatCedis(message.saved)} of ${formatCedis(message.target)}.`
          : `Ayekoo! Woadu wo “${message.name}” botaeɛ ho: ${formatCedis(message.saved)} wɔ ${formatCedis(message.target)} mu.`;
      return en
        ? `${took ? `Noted: ${amount} taken out of` : `Nice: ${amount} added to`} “${message.name}”. You have ${formatCedis(message.saved)} of ${formatCedis(message.target)}, ${formatCedis(pesewasAbs(left))} to go.${message.perWeek !== null ? ` About ${formatCedis(message.perWeek)} a week keeps you on track.` : ""}`
        : `${took ? `Mahyɛ no nsow: woayi ${amount} afiri` : `Ɛyɛ: mede ${amount} aka`} “${message.name}” ho. Wowɔ ${formatCedis(message.saved)} wɔ ${formatCedis(message.target)} mu, aka ${formatCedis(pesewasAbs(left))}.`;
    }
    case "goal_list":
      if (message.items.length === 0)
        return en ? "You have no savings goals yet. Try “Save 500 cedis for school fees by March”." : "Wonni sika korabea botaeɛ biara nnya. Sɔ “Mekora sidi 500 ama sukuu ka ansa na March aduru”.";
      return en
        ? `Your goals: ${message.items.map((g) => `${g.name}, ${formatCedis(g.saved)} of ${formatCedis(g.target)}${g.dueOn ? ` by ${dateWords(g.dueOn, true)}` : ""}`).join("; ")}.`
        : `Wo botaeɛ: ${message.items.map((g) => `${g.name}, ${formatCedis(g.saved)} wɔ ${formatCedis(g.target)} mu`).join("; ")}.`;
    case "goal_removed":
      return en ? `Removed your “${message.name}” goal. Your money wasn't touched: it's wherever you kept it.` : `Mayi wo “${message.name}” botaeɛ no. Mamfa wo sika anka: ɛda baabi a wode sii.`;
    case "goal_unknown":
      return en ? `You don't have a goal called “${message.name}”. Say “my goals” to see them, or “Save 500 for ${message.name.toLowerCase()}” to start one.` : `Wonni botaeɛ a wɔfrɛ no “${message.name}”. Ka “me botaeɛ” na woahu.`;
    case "goal_error":
      return message.error === "more_than_saved"
        ? en ? "That's more than you've put aside for this goal, so I didn't change it." : "Ɛboro deɛ wode asi hɔ ama botaeɛ yi, enti mansesa no."
        : message.error === "too_many_goals"
          ? en ? "You have 20 goals already. Remove one first, like “delete my rent goal”." : "Wowɔ botaeɛ 20 dada. Yi baako kane."
          : en ? "I couldn't reach the server to save that. Please try again in a moment." : "Mantumi anyɛ saa seesei. Yɛ sɛ san sɔ bio.";
    case "received_yes": {
      const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
      const one = (i: (typeof message.items)[number]) =>
        en
          ? `${formatCedis(i.amount)}${i.from ? ` from ${i.from}` : ""}, ${i.network ? networkName(i.network, true) : "MoMo"} message at ${when(i.at)}${i.txnId ? ` (transaction ID ${i.txnId})` : ""}${i.pasted ? ", from a message you pasted" : ""}`
          : `${formatCedis(i.amount)}${i.from ? ` firi ${i.from}` : ""}, ${i.network ? networkName(i.network, true) : "MoMo"} nkra a ɛbaa ${when(i.at)}${i.txnId ? ` (transaction ID ${i.txnId})` : ""}`;
      const pastedNote = message.items.some((i) => i.pasted) ? (en ? " A pasted message is only as true as what was pasted: for certainty, check your balance in your MoMo menu." : " Sɛ ɛyɛ nkra a wode bɛhyɛɛ mu a, hwɛ wo balance wɔ *170# so.") : "";
      return en ? `Yes, the network's own message shows it: ${message.items.map(one).join("; ")}.${pastedNote}` : `Aane, network no ankasa nkra kyerɛ sɛ: ${message.items.map(one).join("; ")}.${pastedNote}`;
    }
    case "received_no": {
      const what = `${message.amount ? formatCedis(message.amount) : en ? "money" : "sika"}${message.name ? (en ? ` from ${message.name}` : ` firi ${message.name}`) : ""}`;
      const warn = message.mistake
        ? en
          ? " Someone saying they sent money “by mistake” and asking for it back is a common scam: don't send anything back yourself. If it was a real mistake, the sender can ask their network to reverse it (MTN: call 100)."
          : " Sɛ obi ka sɛ ɔde sika too wo “mfomsoɔ mu” na ɔpɛ sɛ wode san ma no a, ɛtaa yɛ nnaadaa: mfa hwee nsan mma. Frɛ 100 na hwɛ."
        : "";
      if (!message.linked)
        return en
          ? `I can't check that yet: your MoMo wallet isn't linked. Check your real balance in your MoMo menu (*170# on MTN). Don't trust a text from an ordinary phone number.${warn} To let me check next time, link your wallet on the Money tab.`
          : `Mintumi nhwɛ seesei: wo MoMo wallet nnya mfaa ho. Hwɛ wo balance wɔ *170# so. Nnye nkra a efi fon nɔma a ɛnyɛ network no din nni.${warn}`;
      return en
        ? `No: I don't see ${what} in your MoMo messages from the last 60 days. Real MoMo texts come from the network's name, never from an ordinary phone number. Check your balance in your MoMo menu (*170# on MTN) before you act on it.${warn}`
        : `Daabi: minhu ${what} wɔ wo MoMo nkra mu nnafua 60 a atwam mu. MoMo nkra ankasa fi network no din so, ɛmfi fon nɔma. Hwɛ wo balance wɔ *170# so.${warn}`;
    }
    case "debt_set": {
      const total = message.added ? (en ? ` That's ${formatCedis(message.total)} in all.` : ` Ne nyinaa yɛ ${formatCedis(message.total)}.`) : "";
      return message.owedToMe
        ? en
          ? `Noted: ${message.name} owes you ${formatCedis(message.amount)}.${total} When they pay you by MoMo, I'll mark it paid from the network's message. Or tell me, like “${message.name} paid me 20”.`
          : `Mahyɛ no nsow: ${message.name} de wo ka ${formatCedis(message.amount)}.${total} Sɛ ɔtua wo wɔ MoMo so a, mɛhyɛ no nsow sɛ wɔatua.`
        : en
          ? `Noted: you owe ${message.name} ${formatCedis(message.amount)}.${total} When you pay them back, tell me, like “I paid ${message.name} back 10”, or I'll see it in your MoMo message.`
          : `Mahyɛ no nsow: wode ${message.name} ka ${formatCedis(message.amount)}.${total} Sɛ wotua a, ka kyerɛ me.`;
    }
    case "debt_paid":
      if (message.left <= 0)
        return message.owedToMe
          ? en ? `${message.name} has paid you everything back. Cleared.` : `${message.name} atua wo ka no nyinaa. Awie.`
          : en ? `You've paid ${message.name} everything back. Cleared.` : `Woatua ${message.name} ka no nyinaa. Awie.`;
      return message.owedToMe
        ? en ? `Noted: ${message.name} paid you ${formatCedis(message.paid)}. They still owe you ${formatCedis(message.left)}.` : `Mahyɛ no nsow: ${message.name} atua wo ${formatCedis(message.paid)}. Aka ${formatCedis(message.left)}.`
        : en ? `Noted: you paid ${message.name} ${formatCedis(message.paid)}. You still owe them ${formatCedis(message.left)}.` : `Mahyɛ no nsow: woatua ${message.name} ${formatCedis(message.paid)}. Aka ${formatCedis(message.left)}.`;
    case "debt_list": {
      const list = (items: Array<{ name: string; left: Pesewas }>) => items.map((i) => `${i.name} ${formatCedis(i.left)}`).join(", ");
      const sum = (items: Array<{ left: Pesewas }>) => formatCedis(pesewas(items.reduce((n, i) => n + i.left, 0)));
      const owed = message.owedToMe.length
        ? en ? `Owed to you: ${list(message.owedToMe)} (${sum(message.owedToMe)} in all).` : `Wɔde wo ka: ${list(message.owedToMe)} (${sum(message.owedToMe)}).`
        : en ? "Nobody owes you anything that I know of." : "Obiara mfa wo ka biara.";
      const owe = message.iOwe.length
        ? en ? `You owe: ${list(message.iOwe)} (${sum(message.iOwe)} in all).` : `Wode ka: ${list(message.iOwe)} (${sum(message.iOwe)}).`
        : en ? "You don't owe anyone that I know of." : "Womfa obiara ka biara.";
      const hint = en ? " To add one, say “Ama owes me 50” or “I owe Kofi 20”." : " Sɛ wopɛ sɛ wode bi ka ho a, ka “Ama de me ka 50”.";
      const body = message.which === "owed_to_me" ? owed : message.which === "i_owe" ? owe : `${owed} ${owe}`;
      return message.owedToMe.length + message.iOwe.length === 0 ? body + hint : body;
    }
    case "debt_removed":
      return en ? `Forgotten: nothing about ${message.name} is kept now. No money was moved.` : `Mayi ${message.name} ka no afi hɔ. Sika biara ankɔ baabiara.`;
    case "debt_unknown":
      return en ? `I have nothing written down for ${message.name}. Say “who owes me” or “who do I owe” to see the list.` : `Minni hwee wɔ ${message.name} ho. Ka “hwan na ɔde me ka” na woahu.`;
    case "debt_error":
      return message.error === "too_many"
        ? en ? "You have 50 open already. Clear one first, like “forget Ama's debt”." : "Wowɔ 50 dada. Yi baako kane."
        : message.error === "settled"
          ? en ? "That one is already paid in full." : "Wɔatua no nyinaa dada."
          : en ? "I couldn't reach the server to save that. Please try again in a moment." : "Mantumi anyɛ saa seesei. Yɛ sɛ san sɔ bio.";
    case "budget_set": {
      const name = STRINGS[language].insights.categories[message.category as keyof Strings["insights"]["categories"]] ?? message.category;
      const left = message.max - message.spent;
      return en
        ? `Done: ${formatCedis(message.max)} a month for ${name.toLowerCase()}. So far this month: ${formatCedis(message.spent)}${left >= 0 ? `, ${formatCedis(pesewas(left))} left` : `, ${formatCedis(pesewas(-left))} over`}. It counts payments made here and your linked MoMo messages. A budget only warns you; it never stops a payment.`
        : `Ɛyɛ: ${formatCedis(message.max)} bosome biara ma ${name}. Bosome yi woasɛe ${formatCedis(message.spent)}${left >= 0 ? `, aka ${formatCedis(pesewas(left))}` : `, woaboro so ${formatCedis(pesewas(-left))}`}. Ɛkyerɛ wo nko ara; ɛnsi tua biara kwan.`;
    }
    case "budget_list": {
      if (message.items.length === 0) return en ? "You have no budgets. Try “set a 300 budget for food”." : "Wonni budget biara. Sɔ “fa sidi 300 budget ma aduane”.";
      const cat = (c: string) => STRINGS[language].insights.categories[c as keyof Strings["insights"]["categories"]] ?? c;
      return (en ? "This month: " : "Bosome yi: ") + message.items
        .map((b) => en
          ? `${cat(b.category)} ${formatCedis(b.spent)} of ${formatCedis(b.max)}${b.spent > b.max ? " (over)" : b.spent >= b.max * 0.8 ? " (nearly there)" : ""}`
          : `${cat(b.category)} ${formatCedis(b.spent)} wɔ ${formatCedis(b.max)} mu${b.spent > b.max ? " (aboro so)" : ""}`)
        .join("; ") + ".";
    }
    case "budget_removed": {
      const name = STRINGS[language].insights.categories[message.category as keyof Strings["insights"]["categories"]] ?? message.category;
      return message.found ? (en ? `Removed your ${name.toLowerCase()} budget.` : `Mayi ${name} budget no.`) : en ? `You had no ${name.toLowerCase()} budget.` : `Wonni ${name} budget.`;
    }
    case "susu_started": {
      const often = en ? { daily: "a day", weekly: "a week", monthly: "a month" }[message.frequency] : { daily: "da biara", weekly: "nnawɔtwe biara", monthly: "bosome biara" }[message.frequency];
      const auto = message.collector
        ? en ? ` When you pay ${message.collector} by MoMo, I'll count it from the network's message.` : ` Sɛ wotua ${message.collector} wɔ MoMo so a, mɛkan.`
        : en ? " Each time you pay, tell me “I paid my susu”." : " Sɛ wotua biara a, ka “matua me susu”.";
      return en
        ? `${message.updated ? "Changed" : "Noted"}: ${message.name}, ${formatCedis(message.amount)} ${often}.${auto} When it's your turn, say “I got my susu money, 1000”. I only keep count; the money is with your group.`
        : `${message.updated ? "Masesa" : "Mahyɛ no nsow"}: ${message.name}, ${formatCedis(message.amount)} ${often}.${auto}`;
    }
    case "susu_paid":
      return en
        ? `Noted: ${formatCedis(message.paid)} into ${message.name}. That's ${formatCedis(message.total)} in ${message.count} payment${message.count === 1 ? "" : "s"}.`
        : `Mahyɛ no nsow: ${formatCedis(message.paid)} kɔɔ ${message.name} mu. Ne nyinaa yɛ ${formatCedis(message.total)} (mprɛ ${message.count}).`;
    case "susu_payout": {
      const diff = message.amount - message.paidIn;
      return en
        ? `Congratulations: ${formatCedis(message.amount)} from ${message.name}. You had paid in ${formatCedis(message.paidIn)}${message.paidIn > 0 && diff !== 0 ? ` (${diff > 0 ? `${formatCedis(pesewas(diff))} more than you put in, so far` : `${formatCedis(pesewas(-diff))} less than you put in; the collector's fee may be part of it`})` : ""}.`
        : `Ayekoo: ${formatCedis(message.amount)} fi ${message.name}. Na wode ${formatCedis(message.paidIn)} ato mu.`;
    }
    case "susu_list": {
      if (message.items.length === 0) return en ? "You have no susu written down. Try “I pay 50 into my susu every week”." : "Wonni susu biara. Sɔ “Metua sidi 50 wɔ me susu mu nnawɔtwe biara”.";
      return message.items
        .map((g) => en
          ? `${g.name}: ${formatCedis(g.amount)} ${{ daily: "a day", weekly: "a week", monthly: "a month" }[g.frequency]}, ${formatCedis(g.paidIn)} paid in (${g.count} time${g.count === 1 ? "" : "s"})${g.paidOut ? `, received ${formatCedis(g.paidOut)}` : ""}.`
          : `${g.name}: ${formatCedis(g.paidIn)} (mprɛ ${g.count})${g.paidOut ? `, wonyaa ${formatCedis(g.paidOut)}` : ""}.`)
        .join(" ");
    }
    case "susu_removed":
      return en ? `Removed ${message.name}. No money was moved.` : `Mayi ${message.name}. Sika biara ankɔ baabiara.`;
    case "susu_which":
      return message.names.length === 0
        ? en ? "You have no susu written down yet. Say “I pay 50 into my susu every week” first." : "Wonni susu biara. Ka “Metua sidi 50 wɔ me susu mu nnawɔtwe biara” kane."
        : en ? `Which one: ${message.names.join(", ")}? Say it with the name, like “I paid the ${message.names[0]} susu”.` : `Ɛwhea: ${message.names.join(", ")}?`;
    case "limit_removed":
      return message.count === 0
        ? en ? "You had no limit like that." : "Wonni limit a ɛte saa."
        : en ? `Removed ${message.count === 1 ? "that limit" : `${message.count} limits`}.` : `Mayi ${message.count === 1 ? "limit no" : `limits ${message.count}`}.`;
    case "limit_list":
      if (message.items.length === 0) return en ? "You have no spending limits. Try “Don't let me spend more than 500 cedis a day”." : "Wonni spending limit biara. Sɔ “Mma memfa nnboro sidi 500 da biara”.";
      return en
        ? `Your limits: ${message.items.map((l) => `${formatCedis(l.max)} ${PERIOD_EN[l.period]} (${formatCedis(l.spent)} spent so far)`).join("; ")}.`
        : `Wo limits: ${message.items.map((l) => `${formatCedis(l.max)} ${PERIOD_TW[l.period]} (woasɛe ${formatCedis(l.spent)} dada)`).join("; ")}.`;
    case "over_limit":
      return en
        ? `I stopped this: ${formatCedis(message.amount)} would take you over your limit of ${formatCedis(message.max)} ${PERIOD_EN[message.period]} (you've spent ${formatCedis(message.spent)} so far). To go ahead, change the limit first, for example “remove my ${message.period === "day" ? "daily" : message.period === "week" ? "weekly" : "monthly"} limit”.`
        : `Masi yei kwan: ${formatCedis(message.amount)} bɛma woaboro wo limit ${formatCedis(message.max)} ${PERIOD_TW[message.period]} so (woasɛe ${formatCedis(message.spent)} dada). Sɛ wopɛ sɛ wokɔ so a, sesa limit no kane.`;
    case "reminder_set":
      return en
        ? `Done. ${describeSchedule(message.schedule, true)[0]!.toUpperCase()}${describeSchedule(message.schedule, true).slice(1)}, I'll remind you to: “${message.request}”. Tap the reminder and I'll get it ready; you approve it yourself, nothing is sent by itself.${message.alertsOn ? "" : " Turn on alerts in Profile so the reminder reaches this phone."} Say “my reminders” to see or stop them.`
        : `Ɛyɛ. ${describeSchedule(message.schedule, false)}, mɛkae wo sɛ: “${message.request}”. Mia nkaeɛ no na mɛsiesie; wo ara na wopene so, biribiara nkɔ ne ho.${message.alertsOn ? "" : " Bue alerts wɔ Profile mu na nkaeɛ no aduru fon yi so."} Ka “me nkaeɛ” na woahu anaa woagyae.`;
    case "reminder_list":
      if (message.items.length === 0) return en ? "You have no reminders. Try “Remind me to send Ama 50 cedis every Friday at 6pm”." : "Wonni nkaeɛ biara. Sɔ “Kae me sɛ memfa sidi 50 mma Ama Efiada biara 6pm”.";
      return en
        ? `Your reminders: ${message.items.map((r, i) => `${i + 1}. “${r.request}”, ${describeSchedule(r.schedule, true)}.`).join(" ")} To stop one, say “stop reminder 1”.`
        : `Wo nkaeɛ: ${message.items.map((r, i) => `${i + 1}. “${r.request}”, ${describeSchedule(r.schedule, false)}.`).join(" ")} Sɛ wopɛ sɛ wogyae baako a, ka “gyae reminder 1”.`;
    case "reminder_stopped":
      return message.count === 0
        ? en ? "I couldn't find that reminder. Say “my reminders” to see the list." : "Manhu saa nkaeɛ no. Ka “me nkaeɛ” na woahu list no."
        : en ? `Stopped ${message.count === 1 ? "that reminder" : `${message.count} reminders`}.` : `Mague ${message.count === 1 ? "nkaeɛ no" : `nkaeɛ ${message.count}`}.`;
    case "reminder_failed":
      return message.error === "too_many_reminders"
        ? en ? "You already have 10 reminders. Stop one first: say “my reminders”." : "Wowɔ nkaeɛ 10 dada. Gyae baako kane: ka “me nkaeɛ”."
        : en ? "I couldn't save that reminder just now. Please try again in a moment." : "Mantumi ankora nkaeɛ no seesei. Yɛ sɛ san bɔ mmɔden bio.";
    case "which_bank":
      return en ? "Which bank are you sending from? Tap it, or type its name. I'll use its USSD menu and remember it on this phone." : "Bank bɛn na wode sika firi mu? Mia so anaa kyerɛw ne din. Mede ne USSD menu bɛdi dwuma na mɛkae wɔ fon yi so.";
    case "which_network":
      return en ? "Which network is your mobile money on? Tap MTN, Telecel or AT. I'll remember it on this phone." : "Network bɛn so na wo mobile money wɔ? Mia MTN, Telecel anaa AT. Mɛkae wɔ fon yi so.";
    case "network_set":
      return en
        ? `Got it: ${networkName(message.network, true)}. I'll use its menu from now on. To change it, say “My network is MTN”, “Telecel” or “AT”.`
        : `Mate: ${networkName(message.network, true)}. Mede ne menu bɛdi dwuma firi seesei. Sɛ wopɛ sɛ wosesa a, ka “Me network ne MTN”, “Telecel” anaa “AT”.`;
    case "ussd_not_on_network": {
      const what = { send: "sending", balance: "your balance", momo: "the MoMo menu", airtime_balance: "checking airtime", data: "data bundles", mashup: "Mashup bundles", bill: "paying bills", bank_send: "bank transfers", bank_balance: "bank balance", cash_out: "cash out", cash_in: "deposits", loan: "loans", airtime: "buying airtime" }[message.purpose];
      return en
        ? `I don't have a confirmed ${networkName(message.network)} code for ${what} yet, so I won't guess one. Try ${networkName(message.network, true)}'s own menu, ${ussdCode("momo", message.network)}.`
        : `Minnya ${networkName(message.network)} code a wɔasi so dua ama yei, enti merenhyɛ da nka bi. Sɔ ${networkName(message.network, true)} menu, ${ussdCode("momo", message.network)}.`;
    }
    case "who_is": {
      const r = message.relation.replace(/^(?:my|me|wo)\s+/i, "");
      return en
        ? vary([`Who's your ${r}? Type their name as it's saved in your phone, or their number.`, `What's your ${r}'s name or number?`, `Sure. Which contact is your ${r}? A name or a number is fine.`])
        : `Hwan ne wo ${r}? Kyerɛw ne din sɛdeɛ ɛwɔ wo fon mu, anaa ne nɔma.`;
    }
    case "contacts_denied":
      return en
        ? `I can't look up ${message.name} because contact access was declined on your phone. Say their number instead, or allow Contacts for Voice Finance in your phone's settings.`
        : `Mentumi nhwehwɛ ${message.name} efisɛ woampene contacts so wɔ wo fon so. Ka ne nɔma mmom, anaa ma Voice Finance kwan wɔ wo fon settings mu.`;
    case "ussd_need_number":
      return en
        ? "To send with your MTN MoMo menu I need their number, like “Send 20 cedis to 024 123 4567”, or a name you've saved."
        : "Sɛ wobɛfa wo MTN MoMo menu asoma a, ɛhia me wɔn nɔma, sɛ “Fa sidi 20 kɔma 024 123 4567”, anaa din a woakora.";
    case "no_accounts":
      return en
        ? "You haven't connected an account yet. Open Money below and add your mobile money number. Then I can send from it."
        : "Wonnya nkaa akawnt biara ho. Bue Sika wɔ aseɛ hɔ na fa wo mobile money nɔma ka ho. Ɛno akyi metumi de afi so asoma sika.";
    case "insights_handoff":
      return en
        ? "I'll answer that from your records on the Insights screen. Tap “Open Insights”."
        : "Mɛbua wo wɔ Insights screen no so, firi wo nkrataa mu. Mia “Bue Insights”.";
    case "bill_handoff":
      return en
        ? `Let's finish this on the Bills screen: ${requestText(message.item, true)}. I've filled in what you told me. Tap “Open Bills”.`
        : `Ma yɛnwie yei wɔ Bills screen no so: ${requestText(message.item, false)}. Mede deɛ woka kyerɛɛ me no ahyɛ mu. Mia “Open Bills”.`;
    case "assistant_error":
      return assistantErrorText(message.error, en);
    case "choose_account":
      return [
        message.defaultCannot
          ? en
            ? `Your default account, ${message.defaultCannot}, can't pay this.`
            : `Wo akawnt titiriw, ${message.defaultCannot}, ntumi ntua yei.`
          : "",
        en ? `Which account should I send ${formatCedis(message.amount)} from?` : `Akawnt bɛn mu na memfi mfa ${formatCedis(message.amount)}?`,
        message.cheapest
          ? en
            ? `${message.cheapest.name} is cheapest, with a fee of ${formatCedis(message.cheapest.fee)}.`
            : `${message.cheapest.name} ka na ɛsua koraa: ${formatCedis(message.cheapest.fee)}.`
          : "",
      ]
        .filter(Boolean)
        .join(" ");
    case "correction_unclear":
      return en
        ? "Tell me the new amount, for example “make it 150 cedis”. To change the person or account, cancel and start again."
        : "Ka sika dodoɔ foforɔ no, sɛ nhwɛsoɔ “fa cedis 150”. Sɛ wopɛ sɛ wosesa onipa anaa akawnt no a, gyae na fi aseɛ bio.";
    case "contacts_off":
      return en
        ? `I can't look up ${message.name} because contacts are off. Please give their phone number instead, or turn contacts on in Profile.`
        : `Mentumi nhwehwɛ ${message.name} efisɛ contacts adum. Ma me ne fon nɔma, anaa bue contacts wɔ "Wo ho" mu.`;
    case "same_amount":
      return en ? "That's the amount already on the card." : "Saa sika dodoɔ no na ɛwɔ kaad no so dada.";
    case "secret_warning":
      return en
        ? "Never share your PIN, password or codes, not even with me. I didn't send that anywhere. You'll approve payments on your provider's own screen."
        : "Mma obiara wo PIN, password anaa code, mpo me. Mamfa no ankɔ baabiara. Wobɛpene so wɔ wo provider no ankasa screen so.";
    case "name_mismatch":
      return en
        ? `Check this: the provider says this number belongs to ${message.registered}, not ${message.expected}. Send ${formatCedis(message.amount)} (fee ${formatCedis(message.fee)}) only if that's right.`
        : `Hwɛ yie: provider no se nɔma yi yɛ ${message.registered} dea, ɛnyɛ ${message.expected}. Fa ${formatCedis(message.amount)} (ka ${formatCedis(message.fee)}) kɔ sɛ ɛyɛ nokware nko ara a.`;
    case "no_recent":
      return en
        ? message.yesterday
          ? "I can't find anyone you paid yesterday on this phone. Please say their name or number."
          : "You haven't paid anyone from this phone yet. Please say their name or number."
        : message.yesterday
          ? "Menhu obiara a wotuaa no sika ɛnnɛra wɔ fon yi so. Ka ne din anaa ne nɔma."
          : "Wontuaa obiara sika wɔ fon yi so ɛ. Ka ne din anaa ne nɔma.";
    case "say_again":
      return en ? "Sorry, I wasn't sure I heard that right. Please say it again." : "Kafra, mante no yie. San ka bio.";
    case "mic_problem": {
      const texts: Record<string, [string, string]> = {
        not_allowed: ["The microphone is blocked. Allow it in your browser, or type your request instead.", "Wɔasiw microphone no kwan. Ma kwan wɔ wo browser mu, anaa kyerɛw deɛ wopɛ."],
        no_speech: ["I didn't hear anything. Tap the microphone and try again.", "Mante hwee. Mia microphone no so na san ka bio."],
        unsupported: ["This browser can't do speech recognition. Please type your request.", "Browser yi ntumi nte kasa. Kyerɛw deɛ wopɛ."],
        failed: ["Speech recognition isn't working right now. Please type your request.", "Kasa-tie nnyɛ adwuma seesei. Kyerɛw deɛ wopɛ."],
        busy: ["Too many voice requests just now. Wait a minute, or type your request.", "Woaka nsɛm pii dodo seesei. Twɛn simma baako, anaa kyerɛw deɛ wopɛ."],
        service: ["Twi speech isn't working right now. Please type your request.", "Twi kasa-tie nnyɛ adwuma seesei. Kyerɛw deɛ wopɛ."],
      };
      const pair = texts[message.problem] ?? texts.failed!;
      return en ? pair[0] : pair[1];
    }
    case "balances": {
      const shown = (a: Pesewas | null) => (a === null ? (en ? "balance not available" : "yɛnnya sika dodoɔ no") : formatCedis(a));
      const list = message.lines.map((l) => `${l.name}: ${shown(l.available)}`).join(" · ");
      const missing = message.lines.some((l) => l.available === null);
      if (message.lines.length === 1) return `${list}.`;
      const total = message.total === null ? "" : en ? ` Total: ${formatCedis(message.total)}${missing ? " (not counting accounts whose balance isn't available)" : ""}.` : ` Ne nyinaa: ${formatCedis(message.total)}${missing ? " (akawnt a yɛantumi anhu no nka ho)" : ""}.`;
      return `${en ? "Your balances" : "Wo sika"}: ${list}.${total}`;
    }
  }
}

/** One request in a few words ("Send GH₵100.00 to Ama", "GH₵20.00 airtime for you"). */
export function requestText(item: RequestSummary, en: boolean): string {
  const amount = item.amount === null ? "" : `${formatCedis(item.amount)} `;
  const forWho = item.who ?? (en ? "you" : "wo");
  switch (item.kind) {
    case "transfer":
      return en ? `Send ${amount}to ${item.who ?? "someone"}` : `Fa ${amount}kɔma ${item.who ?? "obi"}`;
    case "airtime":
      return en ? (item.amount === null ? `Airtime for ${forWho}` : `${formatCedis(item.amount)} airtime for ${forWho}`) : `Airtime ${amount}ma ${forWho}`;
    case "data":
      return en ? (item.amount === null ? `Data for ${forWho}` : `${formatCedis(item.amount)} of data for ${forWho}`) : `Data ${amount}ma ${forWho}`;
    case "bill": {
      const due = item.amount === null ? "" : ` (${formatCedis(item.amount)})`;
      return en ? (item.biller ? `Pay your ${item.biller} bill${due}` : `Pay a bill${due}`) : `Tua ${item.biller ? `${item.biller} ` : ""}ka${due}`;
    }
    case "balance":
      return en ? "Check your balance" : "Hwɛ wo sika dodoɔ";
    case "cash_out":
      return en ? `Withdraw ${amount}cash at an agent` : `Yi ${amount}sika wɔ agent hɔ`;
    case "cash_in":
      return en ? `Deposit ${amount}cash at an agent` : `De ${amount}sika gu mu wɔ agent hɔ`;
    case "rule":
      return en ? "Draft an automatic rule" : "Yɛ mmara a ɛyɛ ne ho adwuma ho draft";
    default:
      return en ? "Something I can't do here yet" : "Adeɛ bi a mentumi nyɛ ha";
  }
}

function assistantErrorText(error: string, en: boolean): string {
  const texts: Record<string, [string, string]> = {
    assistant_unclear: ["I couldn't understand that safely. Please say it another way, or use the buttons.", "Mante aseɛ yie. Ka no ɔkwan foforɔ so, anaa mia button no so."],
    assistant_declined: ["I can't help with that request.", "Mentumi mmoa wo wɔ saa adeɛ yi ho."],
    assistant_busy: ["The assistant is busy. Please try again in a moment.", "Ɔboafoɔ no anya adwuma. San hwɛ bio nkyɛ."],
    too_many_requests: ["Please wait a moment before asking again.", "Twɛn kakra ansa na woabisa bio."],
    assistant_too_many: ["Please ask for up to 3 things at a time.", "Bisa nneɛma 3 anaa nea ɛnnɔɔso saa berɛ koro mu."],
  };
  const pair = texts[error] ?? [
    "I couldn't reach the assistant just now. Please try again in a minute. Nothing was sent.",
    "Mantumi anka ɔboafoɔ no seesei. Yɛsrɛ wo, san bɔ mmɔden simma baako mu. Sika biara ankɔ.",
  ];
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
    server_unreachable: [
      "I couldn't reach the server just now, so I couldn't finish. Please try again in a minute. If you had already approved a payment, check Activity first.",
      "Mantumi anka server no seesei, enti mantumi anwie. Yɛsrɛ wo, san bɔ mmɔden simma baako mu. Sɛ na wopene sika soma bi so dada a, hwɛ Activity kane.",
    ],
    risk_acknowledgement_required: [
      "Please read the scam warning and tick the box before confirming. Nothing was sent.",
      "Yɛsrɛ wo, kenkan nnaadaa kɔkɔbɔ no na hyɛ adaka no agyiraeɛ ansa na woasi so dua. Sika biara ankɔ.",
    ],
    over_limit: ["That's more than this account allows in one payment. Nothing was sent.", "Ɛboro deɛ akawnt yi ma kwan prɛko. Sika biara ankɔ."],
    feature_off: ["This service is switched off for a while. Nothing was sent.", "Yɛadum saa dwumadie yi kakra. Sika biara ankɔ."],
    offline: [
      "You're offline, so nothing was sent. Payments need a connection to your provider. You can save it under Payments to send later.",
      "Intanɛt nni hɔ, enti sika biara ankɔ. Sika soma hia intanɛt. Wobɛtumi akora no wɔ Sika a wobɛsoma akyiri yi mu.",
    ],
    sending_paused: [
      "Sending money is paused, so nothing was sent. Open Safety to see why and until when.",
      "Yɛasisi sika soma, enti sika biara ankɔ. Bue Ahobammɔ na hwɛ deɛ enti ne berɛ a ɛbɛba awieeɛ.",
    ],
  };
  const pair = texts[reason] ?? ["Something went wrong. Nothing was sent.", "Biribi ankɔ yie. Sika biara ankɔ."];
  return en ? pair[0] : pair[1];
}
