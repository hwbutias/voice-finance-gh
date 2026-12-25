/** The whole internal API: payments, automation and agent endpoints behind one handler. */

import type { Chat } from "./groq-chat.js";
import type { AgentLedger, AgentNetwork } from "../agent.js";
import type { Pesewas } from "../money.js";
import { createAccountsApi } from "./accounts.js";
import { createAdminApi } from "./admin.js";
import { createAuthApi } from "./auth.js";
import { createAgentApi } from "./agent.js";
import { createAssistantApi, type Interpreter } from "./assistant.js";
import { createAutomationApi } from "./automation.js";
import { createBillsApi } from "./bills.js";
import { createBusinessApi } from "./business.js";
import { createInsightsApi } from "./insights.js";
import { FeatureFlags } from "../db/index.js";
import { json, problem, type ApiRequest, type ApiResponse, type Handler } from "./http.js";
import { createNotificationsApi } from "./notifications.js";
import { createUsageApi } from "./usage.js";
import { createPaymentsApi, type PaymentsDeps } from "./payments.js";
import { createSafetyApi } from "./safety.js";
import { createSweepRunner } from "./sweeps.js";
import { createPushApi, type PushSender } from "./push.js";
import { createRemindersApi } from "./money-reminders.js";
import { createMenuActivityApi } from "./menu-activity.js";
import { createSpendLimitsApi } from "./spend-limits.js";
import { createSavingsGoalsApi } from "./savings-goals.js";
import { createDebtsApi } from "./debts.js";
import { createMoneyCheckApi } from "./money-check.js";
import { createSusuApi } from "./susu.js";
import { createWalletApi } from "./wallet.js";
import { createSpeechApi } from "./speech.js";
import type { Synthesizer, Transcriber } from "../speech/khaya.js";
import { onNewNotification } from "../db/index.js";

export type ApiDeps = PaymentsDeps & {
  transferFee: (providerId: string, amount: Pesewas) => Pesewas;
  reportedFloats: (agentId: string, ledger: AgentLedger) => Promise<Record<AgentNetwork, Pesewas | null>>;
  /** The text assistant's AI service; absent means /assistant/* answers 503. */
  interpreter?: Interpreter | undefined;
  /** The assistant's conversation (Groq); absent means /assistant/chat answers 503. */
  chat?: Chat | undefined;
  /** Development only: sign-in codes come back in the response (no SMS provider yet). */
  revealCode?: boolean;
  newCode?: () => string;
  /** Real mode: a text to one of the person's own numbers (linking a MoMo number); absent: not sent. */
  sendText?: (e164: string, text: string) => Promise<void>;
  /** Real mode: sign-in codes go by SMS, to invited numbers only (see auth.ts). */
  sendCode?: (e164: string, code: string) => Promise<void>;
  allowPhone?: (e164: string) => boolean;
  /** Delivers web push messages (tests use a stand-in). */
  pushSender?: PushSender;
  /** Where push keys come from (VAPID_*); defaults to process.env. */
  env?: NodeJS.ProcessEnv;
  /** Twi speech to text (decision 3: Khaya AI); absent means /speech/transcribe answers 503. */
  transcriber?: Transcriber | null;
  /** Twi voice (Khaya text to speech); absent means /speech/say answers 503. */
  synthesizer?: Synthesizer | null;
};

export function createApi(deps: ApiDeps) {
  const payments = createPaymentsApi(deps);
  const sweeps = createSweepRunner(deps);
  const automation = createAutomationApi({ ...deps, runSweeps: (userId) => sweeps.run(userId) });
  const agent = createAgentApi(deps);
  const assistant = createAssistantApi(deps);
  const manage = createAccountsApi(deps);
  const bills = createBillsApi(deps);
  const notifications = createNotificationsApi(deps);
  const usage = createUsageApi(deps);
  const business = createBusinessApi(deps);
  const insights = createInsightsApi(deps);
  const safety = createSafetyApi(deps);
  // Decision 7: every new notice also goes to the user's phones that asked for push alerts.
  const push = createPushApi({ db: deps.db, authenticate: deps.authenticate, ...(deps.now ? { now: deps.now } : {}), ...(deps.pushSender ? { sender: deps.pushSender } : {}), ...(deps.env ? { env: deps.env } : {}) });
  onNewNotification(deps.db, (userId, notice) => void push.notify(userId, notice));
  const spendLimits = createSpendLimitsApi({ db: deps.db, authenticate: deps.authenticate, ...(deps.now ? { now: deps.now } : {}) });
  const wallet = createWalletApi({ db: deps.db, authenticate: deps.authenticate, notify: push.notify, ...(deps.now ? { now: deps.now } : {}), ...(deps.sendText ? { sendText: deps.sendText } : {}), revealCode: deps.revealCode === true });
  const savingsGoals = createSavingsGoalsApi({ db: deps.db, authenticate: deps.authenticate, ...(deps.now ? { now: deps.now } : {}) });
  const debts = createDebtsApi({ db: deps.db, authenticate: deps.authenticate, ...(deps.now ? { now: deps.now } : {}) });
  const moneyCheck = createMoneyCheckApi({ db: deps.db, authenticate: deps.authenticate, ...(deps.now ? { now: deps.now } : {}) });
  const susu = createSusuApi({ db: deps.db, authenticate: deps.authenticate, ...(deps.now ? { now: deps.now } : {}) });
  const menuActivity = createMenuActivityApi({ db: deps.db, authenticate: deps.authenticate, ...(deps.now ? { now: deps.now } : {}) });
  const reminders = createRemindersApi({ db: deps.db, authenticate: deps.authenticate, notify: push.notify, ...(deps.now ? { now: deps.now } : {}) });
  const auth = createAuthApi(
    { db: deps.db, ...(deps.now ? { now: deps.now } : {}), ...(deps.newCode ? { newCode: deps.newCode } : {}), revealCode: deps.revealCode ?? false,
      ...(deps.sendCode ? { sendCode: deps.sendCode } : {}),
      ...(deps.allowPhone ? { allowPhone: deps.allowPhone } : {}),
      ...(deps.env ? { env: deps.env } : {}),
    },
    deps.authenticate,
  );
  // "/accounts" alone is the payments list; anything under it is account management.
  // ADMIN-001: staff have their own sign-in; customer tokens don't open it.
  const admin = createAdminApi({ db: deps.db, ...(deps.now ? { now: deps.now } : {}), ...(deps.newCode ? { newCode: deps.newCode } : {}), revealCode: deps.revealCode ?? false });
  // ADMIN-001 part 3b: features staff have switched off. Nothing already sent is affected.
  const flags = new FeatureFlags(deps.db);
  const speech = createSpeechApi({ authenticate: deps.authenticate, transcriber: deps.transcriber ?? null, synthesizer: deps.synthesizer ?? null, ...(deps.now ? { now: deps.now } : {}) });
  const switchedOff = (request: ApiRequest): ApiResponse | null => {
    if (request.path.startsWith("/assistant/") && !flags.isOn("assistant"))
      return request.method === "GET" && request.path === "/assistant/status"
        ? json(200, { available: false, kind: null })
        : problem(503, "assistant_unavailable", "The assistant is switched off for now. Please use the buttons.");
    if (request.method === "POST" && request.path === "/automation/rules" && !flags.isOn("new_automation_rules"))
      return problem(503, "feature_off", "New automatic-transfer rules are switched off for now. Your existing rules are unchanged.");
    if (request.method === "POST" && request.path === "/bills/prepare" && !flags.isOn("bill_payments"))
      return problem(503, "feature_off", "Bill, airtime and data payments are switched off for now. Nothing was sent.");
    return null;
  };
  const handler: Handler = (request) => {
    const off = request.path.startsWith("/admin/") ? null : switchedOff(request);
    return off ? Promise.resolve(off) : route(request);
  };
  const route: Handler = (request) =>
    request.path.startsWith("/admin/")
      ? admin(request)
      : request.path.startsWith("/auth/")
      ? auth(request)
      : request.path.startsWith("/speech/")
        ? speech(request)
      : request.path.startsWith("/push/")
        ? push.handler(request)
      : request.path === "/reminders" || request.path.startsWith("/reminders/")
        ? reminders.handler(request)
      : request.path === "/menu-activity" || request.path.startsWith("/menu-activity/")
        ? menuActivity(request)
      : request.path === "/spend-limits" || request.path.startsWith("/spend-limits/")
        ? spendLimits(request)
      : request.path === "/savings-goals" || request.path.startsWith("/savings-goals/")
        ? savingsGoals(request)
      : request.path === "/debts" || request.path.startsWith("/debts/")
        ? debts(request)
      : request.path === "/wallet-check"
        ? moneyCheck(request)
      : request.path === "/susu" || request.path.startsWith("/susu/")
        ? susu(request)
      : request.path === "/wallet" || request.path.startsWith("/wallet/")
        ? wallet(request)
      : request.path === "/usage"
        ? usage(request)
      : request.path === "/notifications" || request.path.startsWith("/notifications/")
        ? notifications(request)
      : request.path.startsWith("/business/")
        ? business(request)
      : request.path === "/safety" || request.path.startsWith("/safety/")
        ? safety(request)
      : request.path.startsWith("/insights/")
        ? insights(request)
      : request.path.startsWith("/bills/") && request.path !== "/bills/prepare" && request.path !== "/bills/routes"
        ? bills(request)
      : request.path.startsWith("/accounts/")
        ? manage(request)
      : request.path.startsWith("/assistant/") ? assistant(request) : request.path.startsWith("/automation/") ? automation.handler(request) : request.path.startsWith("/agent/") ? agent.handler(request) : payments(request);
  return {
    handler,
    /** Provider side: money arrived in a user's account (never called by the app). */
    receiveIncoming: automation.receiveIncoming,
    /** Send the automatic transfers rules have planned (after money arrives, and to resume after an outage). */
    runSweeps: sweeps.run,
    /** Send the money reminders that are due (every minute, and once at start-up). */
    sendReminders: reminders.tick,
    /** Push alerts still being sent (tests wait on this). */
    pushSettled: push.settled,
    /** Server side: finish payments whose provider approval is pending (see payments.ts). */
    reconcileApprovals: payments.reconcileApprovals,
    /** Provider side: the network confirmed or failed an agent transaction (never called by the app). */
    settleAgentTransaction: agent.settle,
  };
}
