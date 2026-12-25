/**
 * Real mode: the API with real providers only. No demo data, no stand-ins, no /dev routes, and
 * sign-in codes go by SMS (never on screen) to invited numbers only.
 *
 * It refuses to start until every real service it needs is connected (liveProblems): a server
 * that quietly fell back to pretend data would be worse than one that doesn't start.
 *
 * Features that still run on sample data (bill payers, cash agents, merchant QR codes) answer
 * "not available yet" here until a real partner supplies them. Agent mode too: agent cash-in and
 * cash-out need the networks to confirm them. Staff sign-in needs an email
 * service, which isn't chosen, so the admin portal is off too.
 */
import type { Chat } from "./groq-chat.js";
import { GATEWAY_TOKEN_MIN, createSmsGatewayApi, gatewaySms } from "./sms-gateway.js";
import type { Database } from "../db/index.js";
import { pesewas, type Pesewas } from "../money.js";
import { normalizeGhanaPhone } from "../phone.js";
import type { FinancialProviderAdapter } from "../provider/types.js";
import type { Synthesizer, Transcriber } from "../speech/khaya.js";
import { AGENT_NETWORKS } from "../agent.js";
import { HUBTEL_CALLBACK_IPS, HubtelProvider, hubtelSms } from "../provider/hubtel.js";
import { arkeselSms } from "../provider/arkesel.js";
import { recordHubtelCallback, sqliteHubtelPaymentStore } from "../provider/hubtel-store.js";
import { createApi } from "./api.js";
import type { Interpreter } from "./assistant.js";
import { problem, type Authenticate, type Handler } from "./http.js";
import type { PushSender } from "./push.js";

/** Sends one text message. Real mode needs one for sign-in codes. */
export type SmsSender = { readonly name: string; send(toE164: string, text: string): Promise<void> };

/** A real payment provider, with the fee from the agreement with it. */
export type LiveProvider = { readonly adapter: FinancialProviderAdapter; fee(amount: Pesewas): Pesewas };

export type LiveServices = {
  sms: SmsSender | null;
  /** By provider ID (the accounts' providerId). */
  providers: Readonly<Record<string, LiveProvider>>;
  /** Settings that were given but can't be used (e.g. half of Hubtel's keys), in plain words. */
  problems?: readonly string[];
};

/** The words of the sign-in SMS. It never asks for anything back. */
/**
 * One SMS (at most 160 characters). With the site's address, the last line is the standard
 * "@host #code" line: Chrome on Android offers to fill the code in with one tap, and iPhones only
 * suggest it on that site, so another site can't trick someone into typing it.
 */
export function signInText(code: string, publicUrl?: string): string {
  const text = `Your Voice Finance code is ${code}. It expires in 5 minutes. Never share it; we never call to ask for it.`;
  const host = /^https:\/\/([^/:\s]+)/.exec(publicUrl ?? "")?.[1];
  return host ? `${text}\n\n@${host} #${code}` : text;
}

/** VF_INVITED_PHONES: Ghana mobile numbers separated by commas. Unreadable entries are reported, never skipped silently. */
export function invitedPhones(raw: string | undefined): { phones: ReadonlySet<string>; unreadable: string[] } {
  const phones = new Set<string>();
  const unreadable: string[] = [];
  for (const entry of (raw ?? "").split(",").map((x) => x.trim()).filter(Boolean)) {
    const phone = normalizeGhanaPhone(entry);
    if (phone.ok) phones.add(phone.phone.e164);
    else unreadable.push(entry);
  }
  return { phones, unreadable };
}

/**
 * VF_PRELAUNCH=1: the real app before Hubtel is connected. Same app, same empty database, no
 * sample data, but behind SITE_PASSWORD, with no payment partner needed (people send with their own
 * MoMo menu, which the app opens), the sign-in code shown on screen while there is no SMS, and the
 * invite list and backups optional. MTN's test system (test money) only with VF_MTN_SANDBOX=1.
 * Once Hubtel's keys are in, remove it: then every real-mode check applies again.
 */
export const isPrelaunch = (env: NodeJS.ProcessEnv) => env.VF_PRELAUNCH === "1";

/** Everything that stops real mode from starting, in plain words. Empty means ready. */
export function liveProblems(env: NodeJS.ProcessEnv, services: LiveServices): string[] {
  const out: string[] = [...(services.problems ?? [])];
  const pre = isPrelaunch(env);
  const invited = invitedPhones(env.VF_INVITED_PHONES);
  if (invited.unreadable.length) out.push(`VF_INVITED_PHONES has entries that aren't Ghana mobile numbers: ${invited.unreadable.length} of them.`);
  else if (invited.phones.size === 0 && !pre) out.push("VF_INVITED_PHONES is empty: list the numbers allowed to sign in (comma-separated).");
  if (pre && (env.SITE_PASSWORD ?? "").length < 12) out.push("Before launch (VF_PRELAUNCH=1) the site must stay behind SITE_PASSWORD (at least 12 characters).");
  if (!services.sms && !pre) out.push("No SMS service is connected, so sign-in codes can't be sent.");
  // Before launch the site may run with no payment partner at all: people then send money with
  // their own network's menu (the app opens MTN's *170# with the steps), never with test money.
  if (Object.keys(services.providers).length === 0 && !pre) out.push("No real payment provider is connected, so no real account can be added.");
  if ((!env.VF_BACKUP_DIR || !env.VF_BACKUP_KEY) && !pre) out.push("Backups are required with real money: set VF_BACKUP_DIR and VF_BACKUP_KEY (docs/DEPLOY-GHANA.md).");
  if (!/^https:\/\/[^/\s]+/.test(env.PUBLIC_URL ?? "")) out.push("PUBLIC_URL must be the site's https:// address (providers send payment results there).");
  return out;
}

/** A provider whose approval prompt is simulated is a stand-in: real mode refuses it. */
export async function liveProviderProblems(services: LiveServices): Promise<string[]> {
  const out: string[] = [];
  for (const [id, p] of Object.entries(services.providers)) {
    if ((await p.adapter.getCapabilities()).simulatedPrompt === true) out.push(`Provider ${id} is a stand-in (its approval prompt is simulated), not a real provider.`);
  }
  return out;
}

/** True if this database holds the development demo data: real mode must not use it. */
export function hasDemoData(db: Database): boolean {
  return db.prepare("SELECT 1 FROM users WHERE id = 'demo-user' UNION SELECT 1 FROM staff WHERE email LIKE '%@staff.demo' LIMIT 1").get() !== undefined;
}

/** Paths that run on sample data today, and what the app is told instead. */
const NOT_LIVE_YET: ReadonlyArray<{ prefix: string; message: string }> = [
  { prefix: "/bills/", message: "Bill, airtime and data payments aren't available yet. They need a billing partner." },
  { prefix: "/cash/", message: "Cash deposits and withdrawals with agents aren't available yet. They need the agent network." },
  { prefix: "/automation/", message: "Smart rules aren't available yet: the networks don't share balances with this app, and each transfer needs your approval." },
  { prefix: "/agent/", message: "Agent mode isn't available yet. It needs the mobile money networks' agent service." },
  { prefix: "/business/", message: "Business tools aren't part of this app: it's for personal payments by voice." },
  { prefix: "/admin/", message: "The staff portal is off in real mode until staff sign-in has an email service." },
];

export type LiveOptions = {
  env: NodeJS.ProcessEnv;
  now?: () => Date;
  newCode?: () => string;
  interpreter?: Interpreter | undefined;
  chat?: Chat | undefined;
  transcriber?: Transcriber | null;
  synthesizer?: Synthesizer | null;
  pushSender?: PushSender;
};

export function createLiveApi(db: Database, authenticate: Authenticate, services: LiveServices, options: LiveOptions) {
  const sms = services.sms;
  const pre = isPrelaunch(options.env);
  if (!sms && !pre) throw new Error("Real mode needs an SMS service.");
  const { phones } = invitedPhones(options.env.VF_INVITED_PHONES);
  const adapters = Object.fromEntries(Object.entries(services.providers).map(([id, p]) => [id, p.adapter]));
  const hubtelStore = sqliteHubtelPaymentStore(db);
  const pending = new Set<Promise<unknown>>();
  const api = createApi({
    db,
    providers: adapters,
    authenticate,
    ...(options.now ? { now: options.now } : {}),
    ...(options.newCode ? { newCode: options.newCode } : {}),
    ...(options.pushSender ? { pushSender: options.pushSender } : {}),
    env: options.env,
    interpreter: options.interpreter,
    chat: options.chat,
    transcriber: options.transcriber ?? null,
    synthesizer: options.synthesizer ?? null,
    // Before launch without SMS, the code is shown on screen (the site is behind SITE_PASSWORD).
    revealCode: !sms,
    sendCode: (e164, code) => (sms ? sms.send(e164, signInText(code, options.env.PUBLIC_URL)) : Promise.resolve()),
    ...(sms ? { sendText: (e164: string, text: string) => sms.send(e164, text) } : {}),
    // Before launch an empty invite list lets any Ghana number in (SITE_PASSWORD guards the site).
    allowPhone: (e164) => phones.has(e164) || (pre && phones.size === 0),
    transferFee: (providerId, amount) => {
      const provider = services.providers[providerId];
      // Never guess a fee: a payment at a provider without an agreed fee is refused.
      if (!provider) throw new Error(`No agreed fee for provider ${providerId}.`);
      return provider.fee(amount);
    },
    // No network reports float balances to us yet: say so (null), never invent a figure.
    reportedFloats: async () => Object.fromEntries(AGENT_NETWORKS.map((n) => [n, null])) as Record<(typeof AGENT_NETWORKS)[number], null>,
  });
  const gateway = createSmsGatewayApi(db, options.env.VF_SMS_GATEWAY_TOKEN?.trim(), options.now ? { now: options.now } : {});
  const handler: Handler = (request) => {
    if (request.path.startsWith("/gateway/sms/")) return gateway(request);
    const callback = /^\/hubtel\/callback\/(receive|send)$/.exec(request.path);
    if (callback && request.method === "POST") {
      // Hubtel's result for a payment step. Not signed, so it is only recorded (decisions come
      // from Hubtel's status checks), and only from Hubtel's documented address.
      const ip = (request.headers["x-forwarded-for"] ?? "").split(",")[0]!.trim() || null;
      const allowed = (options.env.HUBTEL_CALLBACK_IPS ?? HUBTEL_CALLBACK_IPS.join(",")).split(",").map((x) => x.trim()).filter(Boolean);
      if (!ip || !allowed.includes(ip)) return Promise.resolve(problem(403, "forbidden", "Not from Hubtel."));
      const recorded = recordHubtelCallback(db, callback[1] as "receive" | "send", request.body, ip, options.now?.() ?? new Date());
      // A receive result is a hint to check now: Hubtel's status check still decides. Done after
      // the reply, so Hubtel gets its acknowledgement at once.
      const payment = callback[1] === "receive" && recorded.clientReference ? hubtelStore.getByRef(recorded.clientReference) : null;
      if (payment && payment.collectRef === recorded.clientReference) {
        const check = api.reconcileApprovals({ transactionId: payment.transactionId }).catch(() => undefined);
        pending.add(check);
        void check.finally(() => pending.delete(check));
      }
      return Promise.resolve({ status: 200, body: { received: true } });
    }
    const off = NOT_LIVE_YET.find((x) => request.path.startsWith(x.prefix));
    return off ? Promise.resolve(problem(503, "not_live_yet", off.message)) : api.handler(request);
  };
  return {
    handler,
    receiveIncoming: api.receiveIncoming,
    runSweeps: api.runSweeps,
    pushSettled: api.pushSettled,
    /**
     * Hubtel's guidance: no final result after five minutes, ask the status check. Run every
     * minute by site.ts: payments still waiting for approval after 5 minutes (up to a day; older
     * ones are left to the daily review) are checked, and finished if Hubtel collected.
     */
    reconcileApprovals: () => api.reconcileApprovals({ olderThanMs: 5 * 60_000, notOlderThanMs: 24 * 3600_000 }),
    /** Money reminders that are due: pushed to the person's phones. */
    sendReminders: api.sendReminders,
    /** Checks started by callbacks that are still running (tests wait on this). */
    callbacksSettled: () => Promise.all([...pending]).then(() => undefined),
  };
}

/**
 * HUBTEL_FEE: the fee from the agreement with Hubtel, as a percentage and/or a fixed amount in
 * cedis: "0", "1%", "0.50" or "1%+0.50". Rounded up to the pesewa. Null if unreadable.
 */
export function parseFee(raw: string | undefined): ((amount: Pesewas) => Pesewas) | null {
  const m = /^\s*(?:(\d+(?:\.\d+)?)%)?\s*\+?\s*(\d+(?:\.\d{1,2})?)?\s*$/.exec(raw ?? "");
  if (!m || (m[1] === undefined && m[2] === undefined)) return null;
  const percent = Number(m[1] ?? 0);
  const fixed = Math.round(Number(m[2] ?? 0) * 100);
  if (percent > 20) return null;
  return (amount) => pesewas(Math.ceil((amount * percent) / 100 - 1e-9) + fixed);
}

const HUBTEL_PAYMENT_KEYS = ["HUBTEL_API_ID", "HUBTEL_API_KEY", "HUBTEL_COLLECTION_ACCOUNT", "HUBTEL_DISBURSEMENT_ACCOUNT", "HUBTEL_FEE"] as const;
const HUBTEL_SMS_KEYS = ["HUBTEL_SMS_CLIENT_ID", "HUBTEL_SMS_CLIENT_SECRET", "HUBTEL_SMS_FROM"] as const;
const ARKESEL_SMS_KEYS = ["ARKESEL_API_KEY", "ARKESEL_SENDER"] as const;

/**
 * The real services named by the environment: Hubtel payments (decision 2) and Hubtel SMS
 * (decision 6), each only when all of its settings are there. Half a set is reported, never
 * half-used. Keys stay in the server's secret settings.
 */
export async function liveServicesFromEnv(env: NodeJS.ProcessEnv, db?: Database): Promise<LiveServices> {
  const problems: string[] = [];
  const missing = (keys: readonly string[]) => keys.filter((k) => !(env[k] ?? "").trim());
  let sms: SmsSender | null = null;
  const smsMissing = missing(HUBTEL_SMS_KEYS);
  if (smsMissing.length < HUBTEL_SMS_KEYS.length) {
    if (smsMissing.length) problems.push(`Hubtel SMS is half set up: missing ${smsMissing.join(", ")}.`);
    else if (env.HUBTEL_SMS_FROM!.length > 11) problems.push("HUBTEL_SMS_FROM must be Hubtel's approved sender name, at most 11 characters.");
    else sms = hubtelSms({ clientId: env.HUBTEL_SMS_CLIENT_ID!, clientSecret: env.HUBTEL_SMS_CLIENT_SECRET!, from: env.HUBTEL_SMS_FROM! });
  }
  // Arkesel SMS (chosen 18 Dec 2026): used when Hubtel SMS isn't set up.
  const arkMissing = missing(ARKESEL_SMS_KEYS);
  if (!sms && arkMissing.length < ARKESEL_SMS_KEYS.length) {
    if (arkMissing.length) problems.push(`Arkesel SMS is half set up: missing ${arkMissing.join(", ")}.`);
    else if (env.ARKESEL_SENDER!.length > 11) problems.push("ARKESEL_SENDER must be your approved Arkesel sender ID, at most 11 characters.");
    else sms = arkeselSms({ apiKey: env.ARKESEL_API_KEY!, sender: env.ARKESEL_SENDER! });
  }
  // The owner's own SMS phone (vf-sms-gateway): used when no paid SMS service is set up.
  const gatewayToken = (env.VF_SMS_GATEWAY_TOKEN ?? "").trim();
  if (!sms && gatewayToken) {
    if (gatewayToken.length < GATEWAY_TOKEN_MIN) problems.push(`VF_SMS_GATEWAY_TOKEN must be at least ${GATEWAY_TOKEN_MIN} characters (a long random pairing key).`);
    else if (!db) problems.push("The SMS phone needs the database.");
    else sms = gatewaySms(db);
  }
  const providers: Record<string, LiveProvider> = {};
  const payMissing = missing(HUBTEL_PAYMENT_KEYS);
  if (payMissing.length < HUBTEL_PAYMENT_KEYS.length) {
    const fee = parseFee(env.HUBTEL_FEE);
    if (payMissing.length) problems.push(`Hubtel payments are half set up: missing ${payMissing.join(", ")}.`);
    else if (!fee) problems.push('HUBTEL_FEE must be the agreed fee, like "0", "1%", "0.50" or "1%+0.50".');
    else if (!/^https:\/\/[^/\s]+/.test(env.PUBLIC_URL ?? "")) problems.push("Hubtel payments need PUBLIC_URL (the https address Hubtel sends results to).");
    else {
      const adapter = new HubtelProvider({
        apiId: env.HUBTEL_API_ID!,
        apiKey: env.HUBTEL_API_KEY!,
        collectionAccount: env.HUBTEL_COLLECTION_ACCOUNT!,
        disbursementAccount: env.HUBTEL_DISBURSEMENT_ACCOUNT!,
        publicUrl: env.PUBLIC_URL!,
        fee,
        ...(db ? { store: sqliteHubtelPaymentStore(db) } : {}),
      });
      providers.hubtel = { adapter, fee };
    }
  }
  return { sms, providers, problems };
}
