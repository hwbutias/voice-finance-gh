/**
 * UI text in English and Twi.
 *
 * ⚠️ The Twi strings are an unreviewed DRAFT. PRD §11 requires native speakers
 * to validate all terminology before any user sees it. Do not ship as-is.
 */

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
