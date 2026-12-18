/**
 * MTN MoMo sandbox set-up for development: from the two subscription keys MTN gives you
 * (Collections and Disbursements, under your profile at momodeveloper.mtn.com), create the
 * sandbox API users and keys with MTN's provisioning API and keep them in a git-ignored
 * file, so the server can start the MTN connection by itself.
 *
 * Sandbox only. In production MTN issues the API user and key in its partner portal, and
 * they are set as server secrets (see momoConfigFromEnv). Nothing here is ever printed.
 */

import { createHash } from "node:crypto";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { momoConfigFromEnv, MTN_SANDBOX_URL, provisionSandboxUser, type MtnMomoConfig } from "./mtn-momo.js";

export const SANDBOX_FILE = ".env.momo";

type Env = Record<string, string | undefined>;

const fingerprint = (env: Env) =>
  createHash("sha256").update(`${env.MOMO_COLLECTION_KEY}|${env.MOMO_DISBURSEMENT_KEY}`).digest("hex").slice(0, 16);

function readFile(path: string): Env {
  if (!existsSync(path)) return {};
  const out: Env = {};
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const m = /^([A-Z_]+)=(.*)$/.exec(line.trim());
    if (m) out[m[1]!] = m[2]!;
  }
  return out;
}

/**
 * The MTN MoMo configuration for this server, or null when it isn't set up.
 * - All six values in the environment: used as they are (any environment).
 * - Sandbox with just the two subscription keys: the API users are made once and saved.
 */
export async function momoConfigForDev(
  env: Env,
  options: { file?: string; fetch?: typeof fetch; log?: (line: string) => void } = {},
): Promise<MtnMomoConfig | null> {
  const direct = momoConfigFromEnv(env);
  if (direct) return direct;
  if (!env.MOMO_COLLECTION_KEY || !env.MOMO_DISBURSEMENT_KEY) return null;
  if ((env.MOMO_TARGET_ENV || "sandbox") !== "sandbox") {
    throw new Error("Outside the sandbox, set the API users and keys MTN issued (MOMO_COLLECTION_USER, MOMO_COLLECTION_API_KEY, and the same for DISBURSEMENT).");
  }
  const file = options.file ?? SANDBOX_FILE;
  const saved = readFile(file);
  if (saved.MOMO_KEYS_FINGERPRINT === fingerprint(env)) {
    const config = momoConfigFromEnv({ ...saved, ...env, ...pick(saved) });
    if (config) return config;
  }
  const base = env.MOMO_BASE_URL || MTN_SANDBOX_URL;
  const make = (key: string) => provisionSandboxUser(key, { baseUrl: base, ...(options.fetch ? { fetch: options.fetch } : {}) });
  const [collection, disbursement] = await Promise.all([make(env.MOMO_COLLECTION_KEY), make(env.MOMO_DISBURSEMENT_KEY)]);
  const made = {
    MOMO_KEYS_FINGERPRINT: fingerprint(env),
    MOMO_COLLECTION_USER: collection.apiUser,
    MOMO_COLLECTION_API_KEY: collection.apiKey,
    MOMO_DISBURSEMENT_USER: disbursement.apiUser,
    MOMO_DISBURSEMENT_API_KEY: disbursement.apiKey,
  };
  writeFileSync(
    file,
    `# MTN MoMo SANDBOX API users, made by the server from your subscription keys. Secret: never commit.\n${Object.entries(made).map(([k, v]) => `${k}=${v}`).join("\n")}\n`,
    { mode: 0o600 },
  );
  chmodSync(file, 0o600);
  options.log?.(`MTN MoMo sandbox: created API users and saved them in ${file} (git-ignored).`);
  return momoConfigFromEnv({ ...env, ...made });
}

const pick = (saved: Env): Env => ({
  MOMO_COLLECTION_USER: saved.MOMO_COLLECTION_USER,
  MOMO_COLLECTION_API_KEY: saved.MOMO_COLLECTION_API_KEY,
  MOMO_DISBURSEMENT_USER: saved.MOMO_DISBURSEMENT_USER,
  MOMO_DISBURSEMENT_API_KEY: saved.MOMO_DISBURSEMENT_API_KEY,
});
