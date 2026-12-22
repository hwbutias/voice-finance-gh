/**
 * What the development API (main.ts) and the hosted test site (site.ts) share: the assistant,
 * the optional MTN MoMo sandbox, and the simulated providers. Neither is for production.
 * assistantAndSpeech is also used by real mode (live.ts).
 */
import type { Database } from "../db/index.js";
import { claudeInterpreterFromEnv } from "./claude-interpreter.js";
import { createDemoInterpreter } from "./demo-interpreter.js";
import { groqInterpreterFromEnv } from "./groq-interpreter.js";
import { groqChatFromEnv } from "./groq-chat.js";
import { createDevServer } from "./dev.js";
import type { Authenticate } from "./http.js";
import { momoConfigForDev } from "../provider/momo-sandbox.js";
import { MtnMomoProvider } from "../provider/mtn-momo.js";
import { sqliteMomoPaymentStore } from "../provider/momo-store.js";
import { abenaVoiceFromEnv, firstVoice } from "../speech/abena.js";
import { khayaFromEnv, khayaVoiceFromEnv } from "../speech/khaya.js";
import { scheduleRetention } from "../db/retention.js";

/** The assistant and Twi speech, the same in real mode and on the test site. */
export function assistantAndSpeech(env: NodeJS.ProcessEnv) {
  // Claude only when a key is set (this uses API credits). Otherwise the free keyword rules
  // (decision 5: the pilot's choice), unless VF_ASSISTANT=off. The rules never call any service.
  // Groq's free plan when GROQ_API_KEY is set: an AI that understands free-form sentences, with the
  // keyword rules answering whenever Groq can't (busy, offline, the day's free requests used up).
  const groq = env.VF_ASSISTANT === "off" ? undefined : groqInterpreterFromEnv(env);
  const interpreter = claudeInterpreterFromEnv(env) ?? groq ?? (env.VF_ASSISTANT === "off" ? undefined : createDemoInterpreter());
  // Conversation (questions that aren't money actions): Groq's free plan, when its key is set.
  const chat = groqChatFromEnv(env);
  // Twi speech (decision 3): Khaya AI, only when its key is set. Each request uses Khaya credits.
  const transcriber = khayaFromEnv(env);
  // Abena first (Ghanaian English and Twi), then Khaya for Twi if Abena can't answer.
  const synthesizer = firstVoice([abenaVoiceFromEnv(env), khayaVoiceFromEnv(env)]);
  const status = [
    !interpreter
      ? "Text assistant: off (VF_ASSISTANT=off)."
      : interpreter === groq
        ? "Text assistant: Groq free plan (AI; keyword rules when Groq can't answer)."
        : interpreter.kind === "ai"
          ? "Text assistant: Claude (uses API credits; refusal fallbacks on)."
          : "Text assistant: keyword rules (no AI, no cost). Set GROQ_API_KEY for Groq's free AI.",
    transcriber ? "Twi speech and voice: Khaya AI (uses Khaya credits)." : "Twi speech: off (set KHAYA_API_KEY to use Khaya AI).",
    env.ABENA_API_KEY?.trim()
      ? "Spoken replies: Abena AI's Ghanaian English (Akua) and Twi (Abena) voices (uses Abena credits)."
      : "Spoken replies: the phone's own voice for English (set ABENA_API_KEY for Abena AI's Ghanaian voices).",
  ];
  if (chat) status.push("Assistant conversation: Groq free plan (answers questions in English, Twi or both).");
  return { interpreter, chat, transcriber, synthesizer, status };
}

export async function demoApi(db: Database, authenticate: Authenticate, env: NodeJS.ProcessEnv = process.env) {
  const { interpreter, chat, transcriber, synthesizer, status: shared } = assistantAndSpeech(env);
  // MTN MoMo sandbox, only when its subscription keys are set (MOMO_COLLECTION_KEY, MOMO_DISBURSEMENT_KEY).
  // Sandbox money is test money; production needs MTN onboarding and server secrets.
  let momo: MtnMomoProvider | null = null;
  try {
    const config = await momoConfigForDev(env, { log: console.log });
    if (config && config.targetEnvironment !== "sandbox") throw new Error("Only MTN's sandbox can be connected here.");
    // Payments in progress are kept in the database, so a restart mid-payment loses nothing.
    momo = config ? new MtnMomoProvider({ ...config, store: sqliteMomoPaymentStore(db) }) : null;
  } catch (error) {
    console.error(`MTN MoMo sandbox not connected: ${error instanceof Error ? error.message : String(error)}`);
  }
  const live = momo ? { [(await momo.getCapabilities()).providerId]: momo } : {};
  const { handler } = createDevServer(db, authenticate, { interpreter, chat, live, env, transcriber, synthesizer });
  // Data retention (decision 12, docs/RETENTION.md): delete expired short-lived records now, then daily.
  if (env.VF_RETENTION !== "off") scheduleRetention(db);
  const status = [
    ...shared,
    momo ? "MTN MoMo sandbox: connected (test money only; add it under Accounts)." : "MTN MoMo sandbox: not set up (set MOMO_COLLECTION_KEY and MOMO_DISBURSEMENT_KEY).",
  ];
  return { handler, status };
}

/**
 * Before launch (VF_PRELAUNCH=1, live.ts): MTN's sandbox as the payment service until Hubtel is
 * connected. Test money only, and named so in the app. Null when its keys aren't set.
 */
export async function prelaunchMomo(env: NodeJS.ProcessEnv, db: Database): Promise<{ id: string; adapter: MtnMomoProvider } | null> {
  try {
    const config = await momoConfigForDev(env, { log: console.log });
    if (!config) return null;
    if (config.targetEnvironment !== "sandbox") throw new Error("Only MTN's sandbox can be used before launch.");
    const adapter = new MtnMomoProvider({ ...config, providerName: "MTN MoMo (test money until launch)", store: sqliteMomoPaymentStore(db) });
    return { id: (await adapter.getCapabilities()).providerId, adapter };
  } catch (error) {
    console.error(`MTN MoMo test system not connected: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}
