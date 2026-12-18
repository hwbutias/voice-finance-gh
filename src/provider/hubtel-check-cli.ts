/**
 * Check the Hubtel connection before the first real payment (docs/GO-LIVE.md). On the server,
 * with its settings:
 *
 *   npm run hubtel:check                       read-only: keys, allow-list, both account numbers
 *   npm run hubtel:check -- --sms 0244123456   also sends one test SMS to that number
 *
 * Nothing is collected, sent or charged by the payment checks: they look up a reference that was
 * never used. The SMS check sends one real text (Hubtel charges the usual SMS price). Never
 * prints keys.
 */
import { normalizeGhanaPhone } from "../phone.js";
import { HubtelProvider, hubtelSms } from "./hubtel.js";

const env = process.env;
const set = (name: string) => Boolean(env[name]?.trim());
const PAYMENT = ["HUBTEL_API_ID", "HUBTEL_API_KEY", "HUBTEL_COLLECTION_ACCOUNT", "HUBTEL_DISBURSEMENT_ACCOUNT"];
const SMS = ["HUBTEL_SMS_CLIENT_ID", "HUBTEL_SMS_CLIENT_SECRET", "HUBTEL_SMS_FROM"];

let failed = false;
const line = (ok: boolean, text: string) => {
  if (!ok) failed = true;
  console.log(`${ok ? "OK  " : "FAIL"}  ${text}`);
};

for (const name of [...PAYMENT, "HUBTEL_FEE", "PUBLIC_URL", ...SMS]) line(set(name), `${name} ${set(name) ? "is set" : "is missing"}`);

if (PAYMENT.every(set)) {
  const hubtel = new HubtelProvider({
    apiId: env.HUBTEL_API_ID!,
    apiKey: env.HUBTEL_API_KEY!,
    collectionAccount: env.HUBTEL_COLLECTION_ACCOUNT!,
    disbursementAccount: env.HUBTEL_DISBURSEMENT_ACCOUNT!,
    publicUrl: env.PUBLIC_URL ?? "https://example.invalid",
    fee: () => 0 as never,
  });
  for (const c of await hubtel.checkConnection()) line(c.ok, `Hubtel ${c.what}: ${c.detail}`);
} else {
  console.log("      Payment checks skipped: the Hubtel payment settings aren't all set.");
}

const smsAt = process.argv.indexOf("--sms");
if (smsAt !== -1) {
  const to = normalizeGhanaPhone(process.argv[smsAt + 1] ?? "");
  if (!to.ok) line(false, "--sms needs a Ghana phone number, like 0244123456");
  else if (!SMS.every(set)) line(false, "SMS check skipped: the Hubtel SMS settings aren't all set.");
  else {
    try {
      const sms = hubtelSms({ clientId: env.HUBTEL_SMS_CLIENT_ID!, clientSecret: env.HUBTEL_SMS_CLIENT_SECRET!, from: env.HUBTEL_SMS_FROM! });
      await sms.send(to.phone.e164, `${env.HUBTEL_SMS_FROM}: test message from the Hubtel check. No action needed.`);
      line(true, `Hubtel SMS accepted a test text to ${to.phone.e164.slice(0, 7)}…${to.phone.e164.slice(-3)}. Check that it arrives.`);
    } catch (error) {
      line(false, `Hubtel SMS: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}

console.log(failed ? "\nNot ready yet: fix the FAIL lines above." : "\nAll checks passed.");
process.exit(failed ? 1 : 0);
