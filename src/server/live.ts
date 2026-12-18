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
import type { Database } from "../db/index.js";
import type { Pesewas } from "../money.js";
import { normalizeGhanaPhone } from "../phone.js";
import type { FinancialProviderAdapter } from "../provider/types.js";
import type { Synthesizer, Transcriber } from "../speech/khaya.js";
import { AGENT_NETWORKS } from "../agent.js";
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
};

/** The words of the sign-in SMS. It never asks for anything back. */
export const signInText = (code: string) =>
  `Your Voice Finance code is ${code}. It expires in 5 minutes. Don't share it with anyone; we will never call to ask for it.`;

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

/** Everything that stops real mode from starting, in plain words. Empty means ready. */
export function liveProblems(env: NodeJS.ProcessEnv, services: LiveServices): string[] {
  const out: string[] = [];
  const invited = invitedPhones(env.VF_INVITED_PHONES);
  if (invited.unreadable.length) out.push(`VF_INVITED_PHONES has entries that aren't Ghana mobile numbers: ${invited.unreadable.length} of them.`);
  else if (invited.phones.size === 0) out.push("VF_INVITED_PHONES is empty: list the numbers allowed to sign in (comma-separated).");
  if (!services.sms) out.push("No SMS service is connected, so sign-in codes can't be sent.");
  if (Object.keys(services.providers).length === 0) out.push("No real payment provider is connected, so no real account can be added.");
  if (!env.VF_BACKUP_DIR || !env.VF_BACKUP_KEY) out.push("Backups are required with real money: set VF_BACKUP_DIR and VF_BACKUP_KEY (docs/DEPLOY-GHANA.md).");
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
  { prefix: "/agent/", message: "Agent mode isn't available yet. It needs the mobile money networks' agent service." },
  { prefix: "/admin/", message: "The staff portal is off in real mode until staff sign-in has an email service." },
];

export type LiveOptions = {
  env: NodeJS.ProcessEnv;
  now?: () => Date;
  newCode?: () => string;
  interpreter?: Interpreter | undefined;
  transcriber?: Transcriber | null;
  synthesizer?: Synthesizer | null;
  pushSender?: PushSender;
};

export function createLiveApi(db: Database, authenticate: Authenticate, services: LiveServices, options: LiveOptions) {
  const sms = services.sms;
  if (!sms) throw new Error("Real mode needs an SMS service.");
  const { phones } = invitedPhones(options.env.VF_INVITED_PHONES);
  const adapters = Object.fromEntries(Object.entries(services.providers).map(([id, p]) => [id, p.adapter]));
  const api = createApi({
    db,
    providers: adapters,
    authenticate,
    ...(options.now ? { now: options.now } : {}),
    ...(options.newCode ? { newCode: options.newCode } : {}),
    ...(options.pushSender ? { pushSender: options.pushSender } : {}),
    env: options.env,
    interpreter: options.interpreter,
    transcriber: options.transcriber ?? null,
    synthesizer: options.synthesizer ?? null,
    revealCode: false,
    sendCode: (e164, code) => sms.send(e164, signInText(code)),
    allowPhone: (e164) => phones.has(e164),
    transferFee: (providerId, amount) => {
      const provider = services.providers[providerId];
      // Never guess a fee: a payment at a provider without an agreed fee is refused.
      if (!provider) throw new Error(`No agreed fee for provider ${providerId}.`);
      return provider.fee(amount);
    },
    // No network reports float balances to us yet: say so (null), never invent a figure.
    reportedFloats: async () => Object.fromEntries(AGENT_NETWORKS.map((n) => [n, null])) as Record<(typeof AGENT_NETWORKS)[number], null>,
  });
  const handler: Handler = (request) => {
    const off = NOT_LIVE_YET.find((x) => request.path.startsWith(x.prefix));
    return off ? Promise.resolve(problem(503, "not_live_yet", off.message)) : api.handler(request);
  };
  return { handler, receiveIncoming: api.receiveIncoming, runSweeps: api.runSweeps, pushSettled: api.pushSettled };
}

/**
 * The real services named by the environment. None is built in yet: the Hubtel connection
 * (decision 2: payments; decision 6: SMS) is the next step, from Hubtel's own documentation.
 */
export async function liveServicesFromEnv(_env: NodeJS.ProcessEnv): Promise<LiveServices> {
  return { sms: null, providers: {} };
}
