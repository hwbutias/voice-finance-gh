import type { SpeechInput } from "./voice/speech";
import { christmasSeason, festiveWanted, openingDueToday } from "./festive/christmas";
import { ChristmasOpening } from "./festive/ChristmasOpening";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  AutomationScreen,
  NotificationsScreen,
  InsightsScreen,
  SafetyScreen,
  AgentScreen,
  BusinessScreen,
  ScanScreen,
  TransactionDetailScreen,
  RecipientsScreen,
  AccountsScreen,
  BillsScreen,
  CashScreen,
  PaymentDetailScreen,
  ProfileScreen,
  prefetchScreens,
  ScreenLoadBoundary,
  ScreenLoading,
} from "./lazy-screens";
import { Moon, Sun } from "lucide-react";
import { BottomNav } from "./components/BottomNav";
import { IphoneHint } from "./components/install/IphoneHint";
import { ApiInsights, LocalInsights, type InsightsBackend } from "./insights/store";
import { answerInsightCommand } from "./insights/answers";
import { parseInsightCommand } from "../../src/insight-commands.js";
import { ApiSafety, LocalSafety, type SafetyBackend } from "./safety/store";
import { deviceAlerter, deviceAlertsOn } from "./notifications/device";
import { refreshPush } from "./notifications/push";
import { spokenAlerter, spokenAlertsOn } from "./notifications/spoken";
import { feedFromAutomation } from "./notifications/feed";
import { ApiNotifications, LocalNotifications, type NotificationsBackend } from "./notifications/store";
import { AutomationStore, type AutomationBackend } from "./automation/store";
import { ApiAutomationStore } from "./automation/api-store";
import { AgentStore, type AgentBackend, type FloatReport } from "./agent/store";
import { ApiAgentStore } from "./agent/api-store";
import { ApiBusiness, LocalBusiness, type BusinessBackend } from "./business/store";
import { cedis, formatCedis, type Pesewas } from "../../src/money.js";
import { HomeScreen } from "./components/HomeScreen";
import { DEMO_DELAYED, DEMO_DELAYED_ACTIVITY_ID } from "./demo";
import { LIVE } from "./live";
import { shortcutRequest } from "./voice/guided";
import { canFindPhoneContacts, findPhoneContacts } from "./native/bridge";
import { savedNetwork } from "./voice/ussd";
import { savedBank } from "./voice/banks";
import { NetworksScreen } from "./components/networks/NetworksScreen";
import { ApiReminders } from "./voice/reminders";
import { ApiMenuActivity } from "./activity/menu";
import { ApiSpendLimits } from "./voice/limits";
import { ApiSavingsGoals } from "./voice/savings";
import { ApiDebts } from "./voice/debts";
import { ApiBudgets } from "./voice/budgets";
import { ApiSusu } from "./voice/susu";
import { BudgetsCard } from "./components/budgets/BudgetsCard";
import { SusuCard } from "./components/susu/SusuCard";
import { ApiMoneyCheck } from "./wallet/check";
import { GoalsCard } from "./components/savings/GoalsCard";
import { DebtsCard } from "./components/debts/DebtsCard";
import { SpendCard } from "./components/insights/SpendCard";
import { WalletCard } from "./components/wallet/WalletCard";
import { ApiWallet, followPhoneMessages } from "./wallet/wallet";
import { suggestedSim } from "./wallet/sim";
import { momoSmsStatus, setOwnPhone, simCards, useSim as dialOnSim } from "./native/bridge";

const apiReminders = new ApiReminders();
const apiMenuActivity = new ApiMenuActivity();
const apiSpendLimits = new ApiSpendLimits();
const apiSavingsGoals = new ApiSavingsGoals();
const apiDebts = new ApiDebts();
const apiBudgets = new ApiBudgets();
const apiSusu = new ApiSusu();
const apiMoneyCheck = new ApiMoneyCheck();
const apiWallet = new ApiWallet();
import { NotLiveYet } from "./components/NotLiveYet";
import { VoiceScreen } from "./components/voice/VoiceScreen";
import type { MockOutcome } from "../../src/provider/mock.js";
import { PHASES, sessionAt, VoiceSession, type Phase, type RuleControl, type RuleHandoff } from "./voice/session";
import { ApiGateway, LocalGateway, type PaymentGateway } from "./voice/gateway";
import { RecipientBook } from "./recipients/book";
import { ApiTextAssistant } from "./voice/assistant";
import { BrowserSpeech } from "./voice/speech";
import { BrowserRecorder, ServerSpeech, serverTranscribe } from "./voice/server-speech";
import { AppVoice } from "./voice/twi-voice";
import { ICON } from "./components/icon";
import { STRINGS, type Language } from "./i18n";
import { Onboarding } from "./components/onboarding/Onboarding";
import { normalizeGhanaPhone } from "../../src/phone.js";
import { ApiCash, CashFlow, LocalCash } from "./cash/store";
import { ApiBills } from "./bills/api-backend";
import { BillsFlow, LocalBills } from "./bills/store";
import { LocalAccountsStore, type AccountsBackend } from "./accounts/store";
import { ApiAccountsStore } from "./accounts/api-store";
import { ApiActivityStore, LocalActivityStore, type ActivityBackend } from "./activity/store";
import { ActivityScreen } from "./components/activity/ActivityScreen";
import { cleanName, clearProfile, deleteLocalData, loadProfile, updateProfile, type Profile } from "./onboarding/flow";
import { clearSession, LocalSignIn, ServerSignIn, sessionToken } from "./onboarding/sign-in";
import { featureAreas } from "./usage";

/** The demo user's number on the dev server (src/server/dev.ts). */
const DEMO_PHONE = "+233244123456";
import { ApiClient } from "./api/client";
import { giveVoiceConsent, hasVoiceConsent, withdrawVoiceConsent } from "./voice/speech";
import { repliesMuted, setRepliesMuted } from "./voice/voice-out";
import { Connectivity, OFFLINE_ANSWER, PAYMENT_STEPS, refuseOffline, withConnectivity } from "./offline/connectivity";
import { DraftStore, draftIntent, type PaymentDraft } from "./offline/drafts";
import { ConnectivityBanner, DraftsScreen, shownNumber } from "./components/offline/DraftsScreen";
import { applyLowData, loadLowData, NOTICE_CHECK_MS, REUSE_MS, reuseFor, saveLowData } from "./lowdata";
import { applyTextSize, loadSimpleMode, loadTextSize, saveSimpleMode, saveTextSize, TEXT_SIZES, type TextSize } from "./accessibility";

type Theme = "light" | "dark";
/** Where voice payments and automation rules live: the in-browser mock, or the local dev API server (npm run dev:full). */
type DataSource = "local" | "api";
/** The hosted test site is built with VITE_DEFAULT_DATA=api, so phones start on the real server. */
const HOSTED = import.meta.env.VITE_DEFAULT_DATA === "api" || LIVE;
const DEFAULT_DATA: DataSource = HOSTED ? "api" : "local";
type ApiStatus = "checking" | "connected" | "unreachable";

function stored<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  const value = typeof localStorage !== "undefined" ? localStorage.getItem(key) : null;
  return allowed.includes(value as T) ? (value as T) : fallback;
}

/** Query-string overrides make screenshots reproducible: ?theme=dark&lang=tw */
function fromQuery<T extends string>(key: string, allowed: readonly T[]): T | null {
  const value = new URLSearchParams(window.location.search).get(key);
  return allowed.includes(value as T) ? (value as T) : null;
}

/** Worked out once per page load (React may run a state's start-up twice). */
const CHRISTMAS_ON_LOAD =
  festiveWanted() && (new URLSearchParams(window.location.search).get("festive") === "1" ? true : openingDueToday());

export function App() {
  const [theme, setTheme] = useState<Theme>(
    () => fromQuery("theme", ["light", "dark"] as const) ?? stored("brandTheme", ["light", "dark"] as const, "dark"),
  );
  const [language, setLanguage] = useState<Language>(
    () => fromQuery("lang", ["en", "tw"] as const) ?? stored("lang", ["en", "tw"] as const, "en"),
  );
  const t = STRINGS[language];
  // Christmas: the opening (star, light snow, bells) once a day when the app opens. ?festive=0 skips it.
  const [christmas, setChristmas] = useState(CHRISTMAS_ON_LOAD);
  const [data, setData] = useState<DataSource>(
    // Real mode: always the real server; the in-browser demo isn't there.
    () => (LIVE ? "api" : (fromQuery("data", ["local", "api"] as const) ?? stored("data", ["local", "api"] as const, DEFAULT_DATA))),
  );
  // Phase 5: online or not (?offline=1 starts offline, for screenshots). While offline nothing is
  // quoted, confirmed or sent, in the in-browser demo too; payments can be kept as drafts.
  const [connectivity] = useState(() => new Connectivity(fromQuery("offline", ["1"] as const) ? false : undefined));
  const online = useSyncExternalStore(connectivity.subscribe, connectivity.getState);
  const isOnline = () => connectivity.getState();
  const [drafts] = useState(() => new DraftStore());
  const draftList = useSyncExternalStore(drafts.subscribe, drafts.getState);
  const [showDrafts, setShowDrafts] = useState<false | "open" | "blocked">(() => (fromQuery("screen", ["drafts"] as const) ? "open" : false));
  /** The draft being sent in the open conversation; removed once it reaches the provider. */
  const [sendingDraft, setSendingDraft] = useState<string | null>(null);
  const [apiGateway] = useState(() => new ApiGateway("/api"));
  const [apiStatus, setApiStatus] = useState<ApiStatus>("checking");
  const [apiAssistant] = useState(() => new ApiTextAssistant());
  const [speech] = useState(() => new BrowserSpeech());
  // Decision 3: Twi speech through our server and Khaya AI, when the server has it switched on.
  const [twiSpeech] = useState(() => new ServerSpeech(new BrowserRecorder(), serverTranscribe()));
  const [twiSpeechOn, setTwiSpeechOn] = useState(false);
  // English with the phone's voice; Twi with Khaya's voice when the server has it on (decision 3).
  const [voiceOut] = useState(() => new AppVoice());
  // In Twi, the Insights, Business and Agent screens listen through Khaya too (when it's on).
  const twiListen = language === "tw" && twiSpeechOn ? twiSpeech : null;
  // The chat's microphone, chosen at each listen (not when the chat opened): Twi through Khaya once
  // the person picks TWI and the server has it on, else the phone's own recogniser.
  const listenIn = useRef({ tw: false });
  listenIn.current.tw = language === "tw" && twiSpeechOn;
  const [chatSpeech] = useState<SpeechInput>(() => ({
    get available() {
      return listenIn.current.tw ? twiSpeech.available : speech.available;
    },
    // Only "twi" is read (listensInTwi); the phone's own recogniser reports "eng".
    get language(): "twi" | "eng" {
      return listenIn.current.tw ? "twi" : "eng";
    },
    listen: (onPartial: (text: string) => void) => (listenIn.current.tw ? twiSpeech : speech).listen(onPartial),
    stop: () => {
      twiSpeech.stop();
      speech.stop();
    },
  }));
  const [, setTwiVoiceOn] = useState(false);
  const [hidden, setHidden] = useState(false);
  // Phase 5: text size and simplified mode (?text=large&simple=1 for screenshots).
  const [textSize, setTextSize] = useState<TextSize>(() => fromQuery("text", TEXT_SIZES) ?? loadTextSize());
  const [simpleMode, setSimpleMode] = useState(() => (fromQuery("simple", ["1", "0"] as const) ?? (loadSimpleMode() ? "1" : "0")) === "1");
  // Phase 5: low-data mode (?lowdata=1 for screenshots). Read through a ref by the reuse wrappers below.
  const [lowData, setLowData] = useState(() => (fromQuery("lowdata", ["1", "0"] as const) ?? (loadLowData() ? "1" : "0")) === "1");
  const lowDataRef = useRef(lowData);
  lowDataRef.current = lowData;
  const [localAccounts] = useState(() => new LocalAccountsStore());
  const [apiAccounts] = useState(() => new ApiAccountsStore());
  const accountsStore: AccountsBackend = data === "api" ? apiAccounts : localAccounts;
  const accountsState = useSyncExternalStore(accountsStore.subscribe, accountsStore.getState);
  const homeBalances = useMemo(() => reuseFor(() => accountsStore.balances(), REUSE_MS, () => lowDataRef.current), [accountsStore]);
  const [balancesKey, setBalancesKey] = useState(0);
  const loadHomeAccounts = useCallback(() => homeBalances.load(), [homeBalances]);
  // An account connected or removed: the kept balances are out of date.
  const seenAccounts = useRef(accountsState.accounts);
  if (seenAccounts.current !== accountsState.accounts) {
    seenAccounts.current = accountsState.accounts;
    homeBalances.forget();
  }
  const refreshBalances = () => {
    homeBalances.forget();
    setBalancesKey((k) => k + 1);
  };
  const [showAccounts, setShowAccounts] = useState(() => fromQuery("screen", ["accounts"] as const) !== null);
  // Bills (BILL-001): one flow per data source, so switching keeps each one's place.
  // FRAUD-001: one Safety store per data source. The demo's payments, bills and cash share
  // the local one, so pausing sending stops all three.
  const [localSafety] = useState(() => new LocalSafety());
  const [apiSafety] = useState(() => new ApiSafety());
  const safety: SafetyBackend = data === "api" ? apiSafety : localSafety;
  const [showSafety, setShowSafety] = useState<false | "screen" | "report">(() => (fromQuery("screen", ["safety"] as const) ? "screen" : false));
  const [localBillsBackend] = useState(() => new LocalBills(undefined, undefined, localSafety));
  const offlineGuard = <T extends object>(backend: T) => refuseOffline(backend, PAYMENT_STEPS, isOnline, () => OFFLINE_ANSWER);
  const [localBills] = useState(() => new BillsFlow(offlineGuard(localBillsBackend)));
  const [apiBills] = useState(() => new BillsFlow(offlineGuard(new ApiBills())));
  const bills = data === "api" ? apiBills : localBills;
  const [showBills, setShowBills] = useState(() => fromQuery("screen", ["bills"] as const) !== null);
  // IMG-001: scan a merchant's code, then pay it through Bills.
  const [showScan, setShowScan] = useState(() => fromQuery("screen", ["scan"] as const) !== null);
  const [localCash] = useState(() => new CashFlow(offlineGuard(new LocalCash(localSafety))));
  const [apiCash] = useState(() => new CashFlow(offlineGuard(new ApiCash())));
  const cash = data === "api" ? apiCash : localCash;
  const [showCash, setShowCash] = useState(() => fromQuery("screen", ["cash"] as const) !== null);
  // Contacts: allowed unless the user said "Not now" during onboarding (AUTH-09).
  // Default account (ACC-04): only one that is still connected.
  // Saved and recent recipients (REC-001): on this device, shared by every conversation.
  const [recipientBook] = useState(() => new RecipientBook());
  const [localGateway] = useState(() => new LocalGateway(localSafety));
  const [showRecipients, setShowRecipients] = useState(() => fromQuery("screen", ["recipients"] as const) !== null);
  const [showNetworks, setShowNetworks] = useState(() => fromQuery("screen", ["networks"] as const) !== null);
  // The voice conversation stays open (with any requests still to do) while Bills finishes one.
  const [voiceAway, setVoiceAway] = useState(false);
  /** A rule the assistant drafted, waiting for the user to review it on the Rules tab. */
  const [draftedRule, setDraftedRule] = useState<RuleHandoff | null>(null);
  const [ruleControl, setRuleControl] = useState<RuleControl | null>(null);
  const [localInsights] = useState(() => new LocalInsights());
  const [apiInsights] = useState(() => new ApiInsights());
  const insights: InsightsBackend = data === "api" ? apiInsights : localInsights;
  /** Spending questions answered in the chat, from the user's own records (the same answers as the Insights screen). */
  const answerInsight = async (question: string): Promise<string | null> => {
    const command = parseInsightCommand(question);
    if (command.kind === "unknown" || command.kind === "statement") return null;
    const result = await insights.periodData(command.period);
    return result ? answerInsightCommand(command, result, t).text : null;
  };
  const newSession = () => {
    // Real mode: no device contacts on the web (the built-in list is sample names), saved recipients only.
    const contactsAllowed = LIVE ? false : (loadProfile()?.contactsAllowed ?? true);
    const own = normalizeGhanaPhone(loadProfile()?.phone ?? "");
    const ownPhone = own.ok ? own.phone.national : null;
    const defaultAccountId = accountsStore.getState().accounts.find((a) => a.isDefault && a.status === "connected")?.id ?? null;
    return new VoiceSession(
      data === "api"
        ? { gateway: withConnectivity(apiGateway, isOnline), assistant: apiAssistant, speech: chatSpeech, contactsAllowed, defaultAccountId, ownPhone, recipients: recipientBook, insights: answerInsight, askReference: LIVE, ussd: LIVE, ...(canFindPhoneContacts() ? { phoneContacts: findPhoneContacts } : {}), ...(LIVE ? { momoNetwork: savedNetwork, myBank: savedBank, reminders: apiReminders, menuActivity: apiMenuActivity, spendLimits: apiSpendLimits, savingsGoals: apiSavingsGoals, debts: apiDebts, budgets: apiBudgets, susu: apiSusu, moneyCheck: apiMoneyCheck, wallet: apiWallet } : {}), userName: () => cleanName(loadProfile()?.name ?? ""), ...(LIVE ? { unavailable: ["bills", "cash", "rules", "bank"] as const } : {}) }
        : { gateway: withConnectivity(localGateway, isOnline), contactsAllowed, defaultAccountId, ownPhone, recipients: recipientBook },
    );
  };
  const [voice, setVoice] = useState<VoiceSession | null>(() => (fromQuery("screen", ["voice"] as const) ? newSession() : null));
  const [outcome, setOutcome] = useState<MockOutcome>("successful");
  const [mode, setMode] = useState<"personal" | "agent" | "business">(
    // Real mode is personal only: voice payments through the person's own menus. Business and
    // Agent mode are kept in the code for the demo build, off here (owner's decision, 22 Dec 2026).
    () => (LIVE ? "personal" : (fromQuery("mode", ["personal", "agent", "business"] as const) ?? modeOf(loadProfile()?.mode))),
  );
  // First open: onboarding (AUTH-001). Screenshot links that jump to a screen skip it; ?onboarding=1 forces it.
  const [profile, setProfile] = useState<Profile | null>(loadProfile);
  // On a two-SIM phone, the Android app uses the SIM with the number the person signed in with.
  useEffect(() => {
    const own = normalizeGhanaPhone(profile?.phone ?? "");
    if (LIVE && own.ok) setOwnPhone(own.phone.e164);
  }, [profile?.phone]);
  const [onboarding, setOnboarding] = useState(() => {
    const query = new URLSearchParams(window.location.search);
    if (query.get("onboarding") === "1") return true;
    return !loadProfile() && !["screen", "state", "mode"].some((k) => query.has(k));
  });
  const finishOnboarding = (done: Profile) => {
    if (data === "api") reloadApi();
    setProfile(done);
    setOnboarding(false);
    setMode(LIVE ? "personal" : modeOf(done.mode));
  };
  const [localAgent] = useState(() => new AgentStore());
  const [apiAgent] = useState(() => new ApiAgentStore());
  const [localBusiness] = useState(() => new LocalBusiness());
  const [apiBusiness] = useState(() => new ApiBusiness());
  // Real mode has no smart rules yet (no wallet balances or standing approvals from the provider).
  const [tab, setTab] = useState<"home" | "activity" | "automation" | "profile" | "money">(() => fromQuery("screen", LIVE ? (["activity", "profile", "money"] as const) : (["automation", "activity", "profile"] as const)) ?? "home");
  // The MoMo wallet linked from the phone's MoMo messages: new ones are read as they arrive (only once
  // the person turned it on in the wallet card; the phone sends nothing otherwise).
  const [walletVersion, setWalletVersion] = useState(0);
  const [walletFollow, setWalletFollow] = useState(0);
  const [walletLinked, setWalletLinked] = useState(false);
  // The network from the SIM (Android 0.4.8+): used when the person hasn't named one ("My network
  // is Telecel" always wins), and MoMo is dialled on that SIM. Read from the SIM, never guessed.
  useEffect(() => {
    if (!LIVE || savedNetwork.get()) return;
    const sim = suggestedSim(simCards(), loadProfile()?.phone ?? null);
    if (!sim) return;
    savedNetwork.set(sim.network);
    if (sim.subscriptionId !== undefined) dialOnSim(sim.subscriptionId);
  }, []);
  useEffect(() => {
    // Only once signed in on the server, so no message is read before it can be kept.
    if (!LIVE || apiStatus !== "connected" || !profile || momoSmsStatus() !== "on") return;
    return followPhoneMessages(apiWallet, () => setWalletVersion((n) => n + 1));
  }, [walletFollow, apiStatus, profile]);
  /** Real mode: the conversation is home (type or speak, like a chat); the money overview is its own tab. */
  const chatHome = LIVE;
  /** The bar's mic was tapped: the chat listens once it's on screen. */
  const [listenNow, setListenNow] = useState(false);
  const [voiceConsent, setVoiceConsent] = useState(hasVoiceConsent);
  type Device = { id: string; device: string; current: boolean; lastSeenAt: string };
  const [devices, setDevices] = useState<Device[] | null>(null);
  const loadDevices = async () => {
    if (!sessionToken()) return setDevices(null);
    const r = await new ApiClient().call<{ sessions: Array<{ id: string; device: string; current: boolean; last_seen_at: string }> }>("GET", "/auth/sessions");
    setDevices(r.ok ? r.body.sessions.map((d) => ({ id: d.id, device: d.device, current: d.current, lastSeenAt: d.last_seen_at })) : null);
  };
  const [spokenReplies, setSpokenReplies] = useState(() => !repliesMuted());
  const [localSignIn] = useState(() => new LocalSignIn());
  const [serverSignIn] = useState(() => new ServerSignIn());
  const [localActivity] = useState(() => new LocalActivityStore());
  const [apiActivity] = useState(() => new ApiActivityStore());
  const activity: ActivityBackend = data === "api" ? apiActivity : localActivity;
  // Low-data mode: the Activity tab reuses what it fetched a few minutes ago.
  const activityReuse = useMemo(() => reuseFor(() => activity.load(), REUSE_MS, () => lowDataRef.current), [activity]);
  /** Something may have been paid: fetch history now and balances on the next visit to Home. */
  const afterMoneyMoved = () => {
    void activityReuse.refresh();
    homeBalances.forget();
  };
  const activityState = useSyncExternalStore(activity.subscribe, activity.getState);
  // Rows with a details screen: every real payment; in the demo list, only the delayed transfer.
  const canOpenActivity = (id: string) => (activityState.source === "live" ? id in activityState.payments : id === DEMO_DELAYED_ACTIVITY_ID);
  const changeTab = (next: string) => {
    if (next === "profile") {
      // The assistant screen can change these too ("Turn off voice", mute): read them fresh.
      setVoiceConsent(hasVoiceConsent());
      setSpokenReplies(!repliesMuted());
      void loadDevices();
    }
    if (next === "home" || next === "activity" || (next === "automation" && !LIVE) || next === "profile" || (next === "money" && chatHome)) setTab(next);
    if (next === "home") setVoiceAway(false);
  };
  const [localAutomation] = useState(() => new AutomationStore());
  const [localNotices] = useState(() => new LocalNotifications());
  const [apiNotices] = useState(() => new ApiNotifications());
  const notices: NotificationsBackend = data === "api" ? apiNotices : localNotices;
  const noticesState = useSyncExternalStore(notices.subscribe, notices.getState);
  const [showNotifications, setShowNotifications] = useState(() => fromQuery("screen", ["notifications"] as const) !== null);
  const [showInsights, setShowInsights] = useState(() => fromQuery("screen", ["insights"] as const) !== null);
  /** A question from the assistant, asked again on the Insights screen. */
  const [insightsQuestion, setInsightsQuestion] = useState<string | null>(null);
  // Decision 11: free during the pilot; count which areas are used (counts only), when signed in to the server.
  const usageKey = data === "api" && apiStatus === "connected" && profile
    ? featureAreas({ mode, tab: tab === "money" ? "home" : tab, voice: voice !== null && !voiceAway && (!chatHome || tab === "home"), language, bills: showBills, insights: showInsights, cash: showCash, scan: showScan }).join(",")
    : "";
  useEffect(() => {
    if (!usageKey) return;
    const client = new ApiClient();
    for (const area of usageKey.split(",")) void client.call("POST", "/usage", { area }).catch(() => undefined);
  }, [usageKey]);
  // The in-browser demo turns what its automation does into notifications, as the server does.
  useEffect(() => feedFromAutomation(localAutomation, localNotices), [localAutomation, localNotices]);
  // ...and its bill reminders that are due (checked whenever notifications load).
  useEffect(() => {
    localNotices.addCheck(() => {
      for (const { saved, dueDate } of localBillsBackend.dueReminders()) {
        localNotices.push("bill_due", { saved_biller_id: saved.id, counterparty: saved.nickname ?? saved.billerName, reference_masked: saved.referenceMasked, due_date: dueDate });
      }
    });
    void localNotices.load();
  }, [localNotices, localBillsBackend]);
  // Check for new notifications now and then while the app is open (a native app would get pushes).
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void notices.load();
    }, lowData ? NOTICE_CHECK_MS.low : NOTICE_CHECK_MS.normal);
    return () => clearInterval(timer);
  }, [notices, lowData]);
  // Optional alerts on this device for notifications that are new since the app opened.
  // One per data source, so switching source doesn't alert for everything already there.
  const [alerters] = useState(() => ({ local: deviceAlerter(), api: deviceAlerter() }));
  useEffect(() => void alerters[notices.mode](noticesState.items, language === "en", hidden, deviceAlertsOn()), [noticesState.items]);
  // Spoken alerts: never while the assistant is open (it would talk over the conversation).
  const [speakers] = useState(() => {
    const say = (text: string, lang: Language) => voiceOut.speakIn(text, lang);
    return { local: spokenAlerter(say), api: spokenAlerter(say) };
  });
  useEffect(() => void speakers[notices.mode](noticesState.items, language, hidden, spokenAlertsOn() && !voice), [noticesState.items]);
  const [apiAutomation] = useState(() => new ApiAutomationStore());
  const automation: AutomationBackend = data === "api" ? apiAutomation : localAutomation;
  const agent: AgentBackend = data === "api" ? apiAgent : localAgent;
  const business: BusinessBackend = data === "api" ? apiBusiness : localBusiness;
  useEffect(() => void localAutomation.seedDemoRule(), [localAutomation]);
  useEffect(() => void localAccounts.load(), [localAccounts]);
  const automationState = useSyncExternalStore(automation.subscribe, automation.getState);
  const homeRules = automationState.automation.rules.map((r) => ({
    id: r.id,
    name: r.name,
    source: automation.accountName(r.sourceAccountId),
    destination: automation.accountName(r.destinationAccountId),
    threshold: r.maxBalance,
    active: r.status === "active",
    status: r.status,
  }));
  const [detail, setDetail] = useState<string | null>(() => {
    if (fromQuery("screen", ["detail"] as const)) return DEMO_DELAYED_ACTIVITY_ID;
    // A tapped push alert opens the payment it's about (server data only).
    const payment = new URLSearchParams(window.location.search).get("payment");
    return payment && /^tx_[A-Za-z0-9-]{1,64}$/.test(payment) && fromQuery("data", ["api"] as const) ? payment : null;
  });

  // ?screen=voice&state=prepared opens the assistant at a given state (for screenshots).
  useEffect(() => {
    const phase = fromQuery("state", PHASES);
    if (phase) void sessionAt(phase, "successful", data === "api" ? apiGateway : undefined, data === "api" ? apiAssistant : undefined).then(setVoice);
  }, []);

  const [typing, setTyping] = useState(false);
  /** Things that need the provider open "Payments to send later" while offline, saying why. */
  const needsConnection = (open: () => void) => () => (isOnline() ? open() : setShowDrafts("blocked"));
  const sendDraft = (draft: PaymentDraft) => {
    const accountIds = accountsStore.getState().accounts.filter((a) => a.status === "connected").map((a) => a.id);
    const intent = draftIntent(draft, accountIds);
    if (!intent) return;
    const session = newSession();
    session.setNextOutcome(outcome);
    setTyping(false);
    setVoice(session);
    setShowDrafts(false);
    setSendingDraft(draft.id);
    void session.fromDraft(intent, `${formatCedis(draft.amountMinor)} → ${draft.label ?? shownNumber(draft.national)}${draft.note ? ` (“${draft.note}”)` : ""}`);
  };
  // Once the draft's payment reached the provider (successful, pending or unknown), it isn't a draft any more.
  // A payment that failed (nothing sent) keeps its draft, to try again later.
  useEffect(() => {
    if (!voice || !sendingDraft) return;
    return voice.subscribe(() => {
      const result = voice.getState().result;
      if (result && result.status !== "failed") {
        drafts.remove(sendingDraft);
        setSendingDraft(null);
      }
    });
  }, [voice, sendingDraft, drafts]);

  const openVoice = (forTyping = false) => {
    if (!isOnline()) return setShowDrafts("blocked");
    setSendingDraft(null);
    setTyping(forTyping);
    const session = newSession();
    session.setNextOutcome(outcome);
    setVoice(session);
  };
  /**
   * A Siri Shortcut link (?intent=…, src/rails/adapters/guided-handoff.ts): once signed in it
   * becomes an ordinary typed request, so the assistant checks it and asks to confirm as usual.
   * A link never sends anything, and it is removed from the address bar so a reload can't repeat it.
   */
  const [shortcut, setShortcut] = useState<string | null>(() => {
    const query = new URLSearchParams(window.location.search);
    // A money reminder's notification (?ask=…): its request, typed in as words the assistant checks.
    const ask = query.get("ask")?.trim() ?? "";
    const reminder = ask.length >= 4 && ask.length <= 160 && !/\b(pin|password|otp|code)\b/i.test(ask) ? ask : null;
    return shortcutRequest(query.get("intent")) ?? reminder;
  });
  useEffect(() => {
    if (!shortcut || onboarding || mode !== "personal") return;
    // The chat home keeps a conversation open: wait for it and ask there. Elsewhere, open the assistant.
    if (chatHome && !voice) return;
    const words = shortcut;
    setShortcut(null);
    const url = new URL(window.location.href);
    url.searchParams.delete("intent");
    url.searchParams.delete("ask");
    window.history.replaceState(null, "", url);
    if (!isOnline()) return setShowDrafts("blocked");
    setTyping(false);
    if (chatHome && voice) {
      setTab("home");
      setVoiceAway(false);
      void voice.ask(words);
      return;
    }
    const session = newSession();
    session.setNextOutcome(outcome);
    setVoice(session);
    void session.ask(words);
  }, [shortcut, onboarding, mode, voice]); // eslint-disable-line react-hooks/exhaustive-deps
  /** The mic in the bar: on the chat home, listen in the conversation; otherwise open the assistant. */
  const barMic = () => {
    if (!chatHome) return openVoice();
    setTab("home");
    setVoiceAway(false);
    setListenNow(true);
  };
  /** Back to the chat, ready to type. */
  const chatTyping = () => {
    if (!chatHome) return openVoice(true);
    setTab("home");
    setVoiceAway(false);
    setTyping(true);
  };
  const newChat = () => {
    afterMoneyMoved(); // a payment may have been made
    void notices.load();
    const session = newSession();
    session.setNextOutcome(outcome);
    setTyping(false);
    setVoice(session);
  };
  // The chat home always has a conversation ready.
  useEffect(() => {
    if (chatHome && !onboarding && mode === "personal" && tab === "home" && !voice) {
      const session = newSession();
      setVoice(session);
    }
    // newSession reads the latest settings each time; only these decide whether a chat is needed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatHome, onboarding, mode, tab, voice]);
  const jumpTo = (phase: Phase) => void sessionAt(phase, outcome, data === "api" ? apiGateway : undefined, data === "api" ? apiAssistant : undefined).then(setVoice);
  const changeData = (next: DataSource) => {
    setData(next);
    setVoice(null); // a conversation belongs to one data source
  };

  useEffect(() => {
    localStorage.setItem("data", data);
    if (data !== "api") return;
    let live = true;
    setApiStatus("checking");
    void apiGateway.reachable().then((ok) => {
      if (!live) return;
      setApiStatus(ok ? "connected" : "unreachable");
      // Opening the app also checks payments that were still in progress (PRD §36.1).
      // Real mode: nothing to fetch until someone has signed in (sign-in reloads).
      if (ok && (!LIVE || sessionToken())) reloadApi();
      if (ok && sessionToken() && deviceAlertsOn()) void refreshPush(new ApiClient(), language, hidden);
      // Twi listening and the Twi voice: asked until the server answers. The free test server is
      // often still waking up when the app opens, and one failed check left Twi silent all session.
      let tries = 0;
      const speechStatus = () => {
        void new ApiClient()
          .call<{ twi: boolean; twiVoice?: boolean; englishVoice?: boolean }>("GET", "/speech/status")
          .then((answer) => {
            if (!live) return;
            if (!answer.ok) throw new Error("not yet");
            setTwiSpeechOn(answer.body.twi === true);
            voiceOut.twiOn = answer.body.twiVoice === true;
            voiceOut.englishOn = answer.body.englishVoice === true;
            setTwiVoiceOn(voiceOut.twiOn);
          })
          .catch(() => {
            if (live && ++tries < 40) speechTimer = setTimeout(speechStatus, 3_000);
          });
      };
      speechStatus();
    });
    let speechTimer: ReturnType<typeof setTimeout> | undefined;
    return () => {
      live = false;
      clearTimeout(speechTimer);
    };
  }, [data, apiGateway, apiAutomation, apiAgent, apiAccounts, apiActivity]);
  /** Everything from the server again (after signing in or out, the user may be someone else). */
  function reloadApi() {
    // Real mode has no agent mode yet (it needs the networks' agent service), so nothing to load.
    void Promise.all([...(LIVE ? [] : [apiAutomation.load(), apiAgent.load(), apiBusiness.load()]), apiAccounts.load(), activity === apiActivity ? activityReuse.refresh() : apiActivity.load(), apiNotices.load()]);
  }
  const changeOutcome = (next: MockOutcome) => {
    setOutcome(next);
    voice?.setNextOutcome(next);
  };

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    localStorage.setItem("brandTheme", theme);
  }, [theme]);

  useEffect(() => {
    applyTextSize(textSize);
    saveTextSize(textSize);
  }, [textSize]);
  useEffect(() => saveSimpleMode(simpleMode), [simpleMode]);
  useEffect(() => {
    saveLowData(lowData);
    applyLowData(lowData);
  }, [lowData]);

  useEffect(() => {
    document.documentElement.lang = language === "tw" ? "tw" : "en";
    localStorage.setItem("lang", language);
  }, [language]);


  // A screen that couldn't be downloaded: go back to Home (or personal mode).
  const leaveScreen = () => {
    setDetail(null);
    setShowAccounts(false);
    setShowSafety(false);
    setShowBills(false);
    setShowScan(false);
    setShowCash(false);
    setShowRecipients(false);
    setShowNotifications(false);
    setShowInsights(false);
    setTab("home");
    if (mode !== "personal") setMode("personal");
  };

  // Fetch the other screens quietly once the first one is up, unless low-data mode is on
  // (then each is fetched only when opened).
  useEffect(() => {
    if (lowDataRef.current) return;
    const idle = (globalThis as { requestIdleCallback?: (cb: () => void) => number }).requestIdleCallback;
    const start = () => void prefetchScreens();
    if (idle) idle(start);
    else setTimeout(start, 2000);
  }, []);
  return (
    <div className="flex h-full flex-col items-center sm:h-auto sm:min-h-full sm:py-6">
      {christmas && <ChristmasOpening language={language} onDone={() => setChristmas(false)} />}
      {/* Prototype controls: outside the "phone", not part of the product. None in real mode. */}
      {!LIVE && (
      <>
      <div className="flex w-full max-w-[390px] flex-wrap items-center justify-between gap-y-1 px-4 py-2 text-xs text-muted sm:px-0">
        <span className="flex flex-wrap items-center gap-2">
          Prototype · simulated data only
          {!onboarding && !voice && !detail && !showAccounts && !showBills && !showScan && !showCash && !showRecipients && mode === "personal" && (
            <>
              <button type="button" onClick={() => setMode("agent")} className="min-h-8 rounded-full border border-line bg-surface px-2.5 font-medium text-ink">
                Agent mode
              </button>
              <button type="button" onClick={() => setMode("business")} className="min-h-8 rounded-full border border-line bg-surface px-2.5 font-medium text-ink">
                Business mode
              </button>
            </>
          )}
          {!onboarding && (
            <button
              type="button"
              onClick={() => {
                clearSession();
                clearProfile();
                setProfile(null);
                setVoice(null);
                setOnboarding(true);
              }}
              className="min-h-8 rounded-full border border-line bg-surface px-2.5 font-medium text-ink"
            >
              {t.onboarding.restart}
            </button>
          )}
        </span>
        <button
          type="button"
          onClick={() => setTheme(theme === "light" ? "dark" : "light")}
          className="flex min-h-9 items-center gap-1.5 rounded-full border border-line bg-surface px-3 font-medium text-ink"
        >
          {theme === "light" ? <Moon {...ICON} size={14} /> : <Sun {...ICON} size={14} />}
          {theme === "light" ? "Dark mode" : "Light mode"}
        </button>
      </div>

      <DataControls data={data} status={apiStatus} onChange={changeData} />
      {!voice && !detail && !showAccounts && !showBills && !showScan && !showCash && mode === "personal" && tab === "automation" && <AutomationControls store={automation} />}
      {showAccounts && !voice && mode === "personal" && <AccountsControls store={accountsStore} />}
      {mode === "agent" && <AgentControls store={agent} />}
      {voice && !voiceAway && <VoiceControls session={voice} outcome={outcome} onJump={jumpTo} onOutcome={changeOutcome} />}
      </>
      )}

      <div id="app-frame" className="relative flex min-h-0 w-full max-w-[390px] flex-1 flex-col overflow-hidden bg-canvas sm:h-[844px] sm:flex-none sm:rounded-[44px] sm:border sm:border-line sm:shadow-2xl">
        {!onboarding && (
          <div className="sm:px-6 sm:pt-3">
            <ConnectivityBanner t={t} online={online} waiting={showDrafts || voice ? 0 : draftList.length} onOpen={() => setShowDrafts("open")} />
          </div>
        )}
        <ScreenLoadBoundary message={t.screenLoad.offline} retry={t.screenLoad.retry} back={t.screenLoad.back} onBack={leaveScreen}>
        <Suspense fallback={<ScreenLoading label={t.screenLoad.loading} />}>
        {onboarding ? (
          <Onboarding
            t={t}
            language={language}
            onLanguageChange={setLanguage}
            onDone={finishOnboarding}
            voice={voiceOut}
            onLook={setSimpleMode}
            // Real mode: always the server, even when it can't be reached (then sending the code fails and says so).
            signIn={LIVE || (data === "api" && apiStatus === "connected") ? serverSignIn : localSignIn}
          />
        ) : mode === "agent" && LIVE ? (
          <NotLiveYet t={t} feature="agent" onBack={() => setMode("personal")} />
        ) : mode === "agent" ? (
          <AgentScreen store={agent} t={t} language={language} voice={voiceOut} {...(twiListen ? { speech: twiListen } : {})} onSwitchToPersonal={() => setMode("personal")} />
        ) : mode === "business" ? (
          <BusinessScreen
            store={business}
            t={t}
            language={language}
            voice={voiceOut}
            {...(twiListen ? { speech: twiListen } : {})}
            onSwitchToPersonal={() => setMode("personal")}
            accounts={accountsStore}
            {...(LIVE
              ? {}
              : {
                  onSweep: (rule: RuleHandoff) => {
                    // A revenue sweep is an ordinary automation rule: open the rule editor filled in.
                    setDraftedRule(rule);
                    setMode("personal");
                    setTab("automation");
                  },
                })}
          />
        ) : showNetworks ? (
          <NetworksScreen
            t={t}
            language={language}
            onBack={() => setShowNetworks(false)}
            onAsk={(words) => {
              // Started in the chat, with its usual checks and confirmation.
              setShowNetworks(false);
              setShortcut(words);
            }}
          />
        ) : voice && !voiceAway && (!chatHome || tab === "home") ? (
          <>
          <div className="min-h-0 flex-1">
          <VoiceScreen
            session={voice}
            t={t}
            language={language}
            onClose={() => {
              setVoice(null);
              afterMoneyMoved(); // a payment may have been made
              void notices.load();
            }}
            startTyping={typing}
            voiceOut={voiceOut}
            hideBalances={hidden}
            onOpenBills={(handoff) => {
              bills.prefill(handoff);
              setVoiceAway(true);
              setShowBills(true);
            }}
            onOpenCash={(handoff) => {
              cash.prefill(handoff);
              setVoiceAway(true);
              setShowCash(true);
            }}
            onOpenInsights={(question) => {
              setInsightsQuestion(question);
              setVoiceAway(true);
              setShowInsights(true);
            }}
            onOpenRule={(rule) => {
              setDraftedRule(rule);
              setVoiceAway(true);
              setTab("automation");
            }}
            onOpenRuleControl={(control) => {
              setRuleControl(control);
              setVoiceAway(true);
              setTab("automation");
            }}
            onOpenSafety={(report) => {
              setVoiceAway(true);
              setShowSafety(report ? "report" : "screen");
            }}
            {...(chatHome ? { home: { onNewChat: newChat, listenNow, onListened: () => setListenNow(false) } } : {})}
          />
          </div>
          {chatHome && <IphoneHint t={t} />}
          {chatHome && <BottomNav active="home" t={t} onVoice={barMic} onTab={changeTab} simple={simpleMode} noRules={LIVE} chatHome />}
          </>
        ) : chatHome && tab === "home" && mode === "personal" && !voiceAway ? (
          <ScreenLoading label={t.screenLoad.loading} />
        ) : showRecipients ? (
          <RecipientsScreen
            book={recipientBook}
            t={t}
            onBack={() => setShowRecipients(false)}
            verify={async (phone) => {
              // Ask the provider of one of the user's accounts for the registered name.
              const gateway: PaymentGateway = data === "api" ? apiGateway : localGateway;
              const from = (await gateway.balances())[0]?.accountId;
              return from ? gateway.lookupRecipient(from, phone) : null;
            }}
          />
        ) : showAccounts ? (
          <AccountsScreen store={accountsStore} t={t} onBack={() => setShowAccounts(false)} {...(LIVE ? { wallet: <WalletCard t={t} backend={apiWallet} hidden={hidden} onPaste={() => (setShowAccounts(false), chatTyping())} refreshKey={walletVersion} onLinked={() => setWalletFollow((n) => n + 1)} /> } : {})} />
        ) : showScan && LIVE ? (
          <NotLiveYet t={t} feature="scan" onBack={() => setShowScan(false)} />
        ) : showBills && LIVE ? (
          <NotLiveYet t={t} feature="bills" onBack={() => { setShowBills(false); setVoiceAway(false); }} />
        ) : showCash && LIVE ? (
          <NotLiveYet t={t} feature="cash" onBack={() => { setShowCash(false); setVoiceAway(false); }} />
        ) : showScan ? (
          <ScanScreen
            t={t}
            onBack={() => setShowScan(false)}
            onPay={(r) => {
              bills.prefill({ category: null, billerWords: null, reference: r.reference, amount: r.amount, qr: r.qr });
              setShowScan(false);
              setShowBills(true);
            }}
            onPayBill={(bill) => {
              bills.prefill({ category: null, billerWords: null, reference: bill.reference, amount: bill.amount, billerId: bill.billerId });
              setShowScan(false);
              setShowBills(true);
            }}
          />
        ) : showBills ? (
          <BillsScreen
            flow={bills}
            t={t}
            hidden={hidden}
            onBack={() => {
              setShowBills(false);
              void bills.restart();
              afterMoneyMoved(); // a bill may have been paid
              void notices.load();
              setVoiceAway(false); // back to the conversation, if it sent us here
            }}
          />
        ) : showCash ? (
          <CashScreen
            flow={cash}
            t={t}
            hidden={hidden}
            onBack={() => {
              setShowCash(false);
              void cash.restart();
              afterMoneyMoved(); // a withdrawal or deposit may have happened
              void notices.load();
              setVoiceAway(false);
            }}
          />
        ) : detail === DEMO_DELAYED_ACTIVITY_ID ? (
          <TransactionDetailScreen item={DEMO_DELAYED} t={t} onBack={() => setDetail(null)} />
        ) : detail ? (
          <PaymentDetailScreen store={activity} id={detail} t={t} hidden={hidden} onBack={() => setDetail(null)} />
        ) : showInsights ? (
          <InsightsScreen
            store={insights}
            t={t}
            language={language}
            voice={voiceOut}
            {...(twiListen ? { speech: twiListen } : {})}
            hidden={hidden}
            question={insightsQuestion}
            onBack={() => {
              setShowInsights(false);
              setInsightsQuestion(null);
            }}
          />
        ) : showSafety ? (
          <SafetyScreen
            store={safety}
            t={t}
            startOnReport={showSafety === "report"}
            onBack={() => {
              setShowSafety(false);
              void notices.load();
              setVoiceAway(false); // back to the conversation, if it sent us here
            }}
          />
        ) : showDrafts ? (
          <DraftsScreen
            t={t}
            drafts={drafts}
            recipients={recipientBook}
            accounts={accountsState.accounts}
            online={online}
            blocked={showDrafts === "blocked"}
            onBack={() => setShowDrafts(false)}
            onSend={sendDraft}
          />
        ) : showNotifications ? (
          <NotificationsScreen
            store={notices}
            t={t}
            en={language === "en"}
            hidden={hidden}
            voice={voiceOut}
            onBack={() => setShowNotifications(false)}
            onOpenPayment={data === "api" ? (id) => setDetail(id) : undefined}
            onOpenRules={() => {
              setShowNotifications(false);
              setTab("automation");
            }}
            onOpenBill={(savedId) => {
              bills.openSaved(savedId);
              setShowNotifications(false);
              setShowBills(true);
            }}
            onOpenSafety={() => {
              setShowNotifications(false);
              setShowSafety("screen");
            }}
          />
        ) : tab === "activity" ? (
          <>
            <div className="min-h-0 flex-1">
              <ActivityScreen store={activity} load={activityReuse.load} onRefresh={lowData ? () => void activityReuse.refresh() : undefined} t={t} hidden={hidden} onOpen={setDetail} openable={canOpenActivity} menu={LIVE ? apiMenuActivity : undefined} wallet={LIVE ? apiWallet : undefined} />
            </div>
            <BottomNav active="activity" t={t} onVoice={barMic} onTab={changeTab} simple={simpleMode} noRules={LIVE} chatHome={chatHome} />
          </>
        ) : tab === "profile" ? (
          <>
            <div className="min-h-0 flex-1">
              <ProfileScreen
                t={t}
                profile={profile}
                settings={{ language, theme, hidden, voiceConsent, spokenReplies, textSize, simpleMode, lowData }}
                accounts={accountsStore}
                onLanguage={(next) => {
                  setLanguage(next);
                  setProfile(updateProfile({ language: next }) ?? profile);
                }}
                onTheme={setTheme}
                onHidden={setHidden}
                onTextSize={setTextSize}
                onSimpleMode={setSimpleMode}
                onLowData={setLowData}
                onVoiceConsent={(on) => {
                  if (on) giveVoiceConsent();
                  else withdrawVoiceConsent();
                  setVoiceConsent(on);
                }}
                onSpokenReplies={(on) => {
                  setRepliesMuted(!on);
                  setSpokenReplies(on);
                }}
                onContacts={(on) => setProfile(updateProfile({ contactsAllowed: on }) ?? profile)}
                onName={(name) => setProfile(updateProfile({ name }) ?? profile)}
                onManageAccounts={() => setShowAccounts(true)}
                onRecipients={() => setShowRecipients(true)}
               
                onSafety={() => setShowSafety("screen")}
                devices={devices}
                onSignOutDevice={(id) => void new ApiClient().call("DELETE", `/auth/sessions/${id}`).then(loadDevices)}
                {...(LIVE ? {} : { onAgentMode: () => setMode("agent") })}
                {...(LIVE ? {} : { onBusinessMode: () => setMode("business") })}
                onSignOut={() => {
                  if (sessionToken()) void new ApiClient().call("POST", "/auth/sign-out").finally(() => {
                    clearSession();
                    if (data === "api") reloadApi();
                  });
                  clearProfile();
                  setProfile(null);
                  setTab("home");
                  setOnboarding(true);
                }}
                {...(data === "api" && sessionToken()
                  ? {
                      onCloseAccount: async () => {
                        const r = await new ApiClient().call("POST", "/auth/close-account", { confirm: "close_my_account" });
                        if (!r.ok) return r.error === "payments_in_progress" ? "payments_in_progress" : "failed";
                        // The account is closed on the server: clear this phone too and start again.
                        clearSession();
                        deleteLocalData();
                        drafts.clear();
                        recipientBook.reload();
                        setProfile(null);
                        setVoiceConsent(false);
                        setSpokenReplies(true);
                        void localAccounts.load();
                        reloadApi();
                        setTab("home");
                        setOnboarding(true);
                        return "closed";
                      },
                    }
                  : {})}
                onDeleteData={() => {
                  if (sessionToken()) void new ApiClient().call("POST", "/auth/sign-out");
                  deleteLocalData();
                  drafts.clear();
                  recipientBook.reload();
                  setProfile(null);
                  setVoiceConsent(false);
                  setSpokenReplies(true);
                  void localAccounts.load();
                  setTab("home");
                  setOnboarding(true);
                }}
              />
            </div>
            <BottomNav active="profile" t={t} onVoice={barMic} onTab={changeTab} simple={simpleMode} noRules={LIVE} chatHome={chatHome} />
          </>
        ) : tab === "automation" ? (
          <>
            <div className="min-h-0 flex-1">
              <AutomationScreen
                key={draftedRule ? "drafted" : ruleControl ? "control" : "rules"}
                store={automation}
                t={t}
                drafted={draftedRule}
                control={ruleControl}
                onControlDone={() => {
                  setRuleControl(null);
                  setVoiceAway(false); // back to the conversation that asked
                }}
                onOpenPayment={data === "api" ? (id) => setDetail(id) : undefined}
                onDraftDone={() => {
                  setDraftedRule(null);
                  setVoiceAway(false); // back to the conversation that drafted it
                }}
              />
            </div>
            <BottomNav active="automation" t={t} onVoice={barMic} onTab={changeTab} simple={simpleMode} noRules={LIVE} chatHome={chatHome} />
          </>
        ) : (
          <>
            <main className="flex-1 overflow-y-auto">
              <HomeScreen
                t={t}
                language={language}
                onLanguageChange={setLanguage}
                now={new Date()}
                onOpenActivity={setDetail}
                {...(data === "api" || automationState.automation.rules.length > 0 ? { rules: homeRules } : {})}
                name={!LIVE && (data === "local" || !sessionToken() || profile?.phone === DEMO_PHONE) ? "Akua" : ""}
                onOpenRules={() => setTab("automation")}
                showRules={!LIVE}
                unread={noticesState.unread}
                onOpenNotifications={() => setShowNotifications(true)}
                onOpenInsights={() => setShowInsights(true)}
                onType={chatTyping}
                hidden={hidden}
                onToggleHidden={() => setHidden(!hidden)}
                loadAccounts={loadHomeAccounts}
                accountsVersion={accountsState.accounts}
                onManageAccounts={() => setShowAccounts(true)}
                activity={activityState.items.slice(0, 5)}
                openableActivity={activityState.items.filter((i) => canOpenActivity(i.id)).map((i) => i.id)}
                onSeeAllActivity={() => setTab("activity")}
                {...(LIVE ? {} : { onPayBills: needsConnection(() => setShowBills(true)), onWithdraw: needsConnection(() => setShowCash(true)) })}
                waitingDrafts={draftList.length}
                onOpenDrafts={() => setShowDrafts("open")}
                online={online}
                balancesKey={balancesKey}
                lowData={lowData}
                onRefreshBalances={refreshBalances}
                {...(LIVE ? {} : { onScan: () => setShowScan(true) })}
                simple={simpleMode}
                onSpeak={barMic}
                walletLinked={walletLinked}
                {...(LIVE ? { goals: (<><WalletCard onView={setWalletLinked} signInPhone={profile?.phone ?? null} savedNetwork={savedNetwork.get()} onNetwork={(n) => savedNetwork.set(n)} t={t} backend={apiWallet} hidden={hidden} onPaste={chatTyping} refreshKey={`${tab}-${walletVersion}`} onLinked={() => setWalletFollow((n) => n + 1)} /><SpendCard t={t} hidden={hidden} onOpen={() => setShowInsights(true)} refreshKey={`${tab}-${walletVersion}`} /><BudgetsCard t={t} backend={apiBudgets} hidden={hidden} onAsk={chatTyping} refreshKey={`${tab}-${walletVersion}`} /><GoalsCard t={t} backend={apiSavingsGoals} hidden={hidden} onAsk={chatTyping} refreshKey={tab} /><DebtsCard t={t} backend={apiDebts} hidden={hidden} onAsk={chatTyping} refreshKey={`${tab}-${walletVersion}`} /><SusuCard t={t} backend={apiSusu} hidden={hidden} onAsk={chatTyping} refreshKey={`${tab}-${walletVersion}`} /></>) } : {})}
              />
            </main>
            <BottomNav active={chatHome ? "money" : "home"} t={t} onVoice={barMic} onTab={changeTab} simple={simpleMode} noRules={LIVE} chatHome={chatHome} />
          </>
        )}
        </Suspense>
        </ScreenLoadBoundary>
      </div>
    </div>
  );
}

/** Prototype control: send voice payments to the in-browser mock or the local dev API. */
function DataControls({ data, status, onChange }: { data: DataSource; status: ApiStatus; onChange: (next: DataSource) => void }) {
  const select = "min-h-8 rounded-lg border border-line bg-surface px-1.5 text-ink";
  const note: Record<ApiStatus, string> = {
    checking: "checking…",
    connected: HOSTED ? "connected · test data, may reset" : "connected · saved in the dev database",
    unreachable: HOSTED ? "not reachable · try again in a minute" : "not reachable · start it with npm run dev:full",
  };
  return (
    <div className="flex w-full max-w-[390px] flex-wrap items-center gap-x-2 gap-y-1 px-4 pb-2 text-xs text-muted sm:px-0">
      <label className="flex items-center gap-1.5">
        Data comes from
        <select className={select} value={data} onChange={(e) => onChange(e.target.value as DataSource)} aria-label="Data source">
          <option value="local">Local demo (in browser)</option>
          <option value="api">{HOSTED ? "Test server" : "Dev API server"}</option>
        </select>
      </label>
      {data === "api" && (
        <span role="status" className={status === "unreachable" ? "font-medium text-error" : undefined}>
          {note[status]}
        </span>
      )}
    </div>
  );
}

/** Prototype controls for the assistant: jump to any state, choose the next payment outcome. */
function VoiceControls({
  session,
  outcome,
  onJump,
  onOutcome,
}: {
  session: VoiceSession;
  outcome: MockOutcome;
  onJump: (phase: Phase) => void;
  onOutcome: (outcome: MockOutcome) => void;
}) {
  const { phase, transaction } = useSyncExternalStore(session.subscribe, session.getState);
  const select = "min-h-8 rounded-lg border border-line bg-surface px-1.5 text-ink";
  const unsettled = transaction && ["pending", "unknown", "disputed"].includes(transaction.status);
  return (
    <div className="flex w-full max-w-[390px] flex-wrap items-center gap-x-3 gap-y-1 px-4 pb-2 text-xs text-muted sm:px-0">
      <label className="flex items-center gap-1.5">
        Jump to state
        <select className={select} value={phase} onChange={(e) => onJump(e.target.value as Phase)}>
          {PHASES.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-center gap-1.5">
        Next payment outcome
        <select className={select} value={outcome} onChange={(e) => onOutcome(e.target.value as MockOutcome)}>
          {(["successful", "failed", "pending", "unknown"] as const).map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      </label>
      {unsettled && (
        <span className="flex items-center gap-1.5">
          Provider settles:
          {(["successful", "failed"] as const).map((o) => (
            <button key={o} type="button" className={`${select} px-2`} onClick={() => void session.simulateSettlement(o)}>
              {o}
            </button>
          ))}
          <span>(then tap “Check status”)</span>
        </span>
      )}
    </div>
  );
}

/** Prototype controls for automation: simulate provider notifications of incoming money. */
function AutomationControls({ store }: { store: AutomationBackend }) {
  const { accounts, lastEvent } = useSyncExternalStore(store.subscribe, store.getState);
  const [accountId, setAccountId] = useState("mtn-momo-main");
  const [amount, setAmount] = useState<Pesewas>(cedis(4_000));
  const select = "min-h-8 rounded-lg border border-line bg-surface px-1.5 text-ink";
  return (
    <div className="flex w-full max-w-[390px] flex-wrap items-center gap-x-2 gap-y-1 px-4 pb-2 text-xs text-muted sm:px-0">
      <span>Money arrives:</span>
      <select className={select} value={amount} onChange={(e) => setAmount(Number(e.target.value) as Pesewas)} aria-label="Amount">
        {[300, 1_000, 4_000].map((c) => (
          <option key={c} value={cedis(c)}>
            {formatCedis(cedis(c))}
          </option>
        ))}
      </select>
      <select className={select} value={accountId} onChange={(e) => setAccountId(e.target.value)} aria-label="Account">
        {accounts.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </select>
      <button type="button" className={`${select} px-2`} onClick={() => void store.receive(accountId, amount)}>
        Receive
      </button>
      <button type="button" className={`${select} px-2`} disabled={!lastEvent} onClick={() => void store.resendLastEvent()}>
        Resend last notification
      </button>
    </div>
  );
}

/** Prototype controls for accounts: answer the provider's "link this account?" prompt, or end a connection. */
function AccountsControls({ store }: { store: AccountsBackend }) {
  const { pending, accounts } = useSyncExternalStore(store.subscribe, store.getState);
  const connected = accounts.filter((a) => a.status === "connected");
  const [accountId, setAccountId] = useState("");
  const chosen = connected.find((a) => a.id === accountId)?.id ?? connected[0]?.id ?? "";
  const select = "min-h-8 rounded-lg border border-line bg-surface px-1.5 text-ink";
  return (
    <div className="flex w-full max-w-[390px] flex-wrap items-center gap-x-2 gap-y-1 px-4 pb-2 text-xs text-muted sm:px-0">
      {pending?.status === "waiting" ? (
        <span className="flex items-center gap-1.5">
          Provider prompt ({pending.providerName}):
          <button type="button" className={`${select} px-2`} onClick={() => void store.answerLinkDemo("approve")}>
            Approve on provider prompt
          </button>
          <button type="button" className={`${select} px-2`} onClick={() => void store.answerLinkDemo("decline")}>
            Decline
          </button>
        </span>
      ) : (
        <span className="flex items-center gap-1.5">
          Provider permission ends:
          <select className={select} value={chosen} onChange={(e) => setAccountId(e.target.value)} aria-label="Account to expire">
            {connected.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
          <button type="button" className={`${select} px-2`} disabled={!chosen} onClick={() => void store.expireDemo(chosen)}>
            Expire now
          </button>
        </span>
      )}
    </div>
  );
}

/** Prototype controls for agent mode: answer for pending transactions, and choose what providers report. */
function AgentControls({ store }: { store: AgentBackend }) {
  const { ledger, floatReport } = useSyncExternalStore(store.subscribe, store.getState);
  const pending = ledger.transactions.find((tx) => tx.status === "pending");
  const select = "min-h-8 rounded-lg border border-line bg-surface px-1.5 text-ink";
  return (
    <div className="flex w-full max-w-[390px] flex-wrap items-center gap-x-2 gap-y-1 px-4 pb-2 text-xs text-muted sm:px-0">
      {pending ? (
        <span className="flex items-center gap-1.5">
          Network answers {pending.id.slice(-4)}:
          {(["confirmed", "failed"] as const).map((o) => (
            <button key={o} type="button" className={`${select} px-2`} onClick={() => void store.settle(pending.id, o)}>
              {o}
            </button>
          ))}
        </span>
      ) : (
        <span>No pending transactions</span>
      )}
      <label className="flex items-center gap-1.5">
        Float report
        <select className={select} value={floatReport} onChange={(e) => void store.setFloatReport(e.target.value as FloatReport)}>
          <option value="matches">matches records</option>
          <option value="mtn_short">MTN GH₵50 short</option>
          <option value="at_unreachable">AT unreachable</option>
        </select>
      </label>
    </div>
  );
}

/** The app's screen set for the mode chosen at sign-up. */
function modeOf(mode: Profile["mode"] | undefined): "personal" | "agent" | "business" {
  return mode === "agent" ? "agent" : mode === "business" ? "business" : "personal";
}
