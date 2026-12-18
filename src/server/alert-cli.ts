/**
 * Run by systemd when a timed job fails (deploy/voice-finance-alert@.service):
 *
 *   node dist/src/server/alert-cli.js voice-finance-hubtel-review
 *
 * Reads the job's exit code from systemd and texts VF_ALERT_PHONES with Hubtel SMS. If it can't
 * text anyone, it says why in the log and exits 1, so `systemctl --failed` shows the alert too.
 */
import { execFileSync } from "node:child_process";
import { hubtelSms } from "../provider/hubtel.js";
import { alertPhones, alertText } from "./alerts.js";

// systemd passes the failed job's name without ".service" (OnFailure=...@%N.service).
const arg = process.argv[2] ?? "";
if (!/^[\w.@-]+$/.test(arg)) {
  console.error("Usage: alert-cli.js <job name>");
  process.exit(1);
}
const unit = arg.endsWith(".service") ? arg : `${arg}.service`;
let exitCode: number | null = null;
try {
  const out = execFileSync("systemctl", ["show", unit, "-p", "ExecMainStatus", "--value"], { encoding: "utf8" }).trim();
  exitCode = /^\d+$/.test(out) ? Number(out) : null;
} catch {
  exitCode = null;
}
const text = alertText(unit, exitCode);
console.log(text);

const env = process.env;
const { phones, bad } = alertPhones(env.VF_ALERT_PHONES);
if (bad.length) console.error(`VF_ALERT_PHONES has ${bad.length} number(s) that aren't Ghana phone numbers.`);
if (!phones.length) {
  console.error("No alert sent: VF_ALERT_PHONES is empty.");
  process.exit(1);
}
if (!env.HUBTEL_SMS_CLIENT_ID || !env.HUBTEL_SMS_CLIENT_SECRET || !env.HUBTEL_SMS_FROM) {
  console.error("No alert sent: the Hubtel SMS settings aren't all set.");
  process.exit(1);
}
const sms = hubtelSms({ clientId: env.HUBTEL_SMS_CLIENT_ID, clientSecret: env.HUBTEL_SMS_CLIENT_SECRET, from: env.HUBTEL_SMS_FROM });
let failed = 0;
for (const phone of phones) {
  try {
    await sms.send(phone, text);
  } catch (error) {
    failed += 1;
    console.error(`Alert to ${phone.slice(0, 7)}…${phone.slice(-3)} not sent: ${error instanceof Error ? error.message : String(error)}`);
  }
}
console.log(`Alert texted to ${phones.length - failed} of ${phones.length} phone(s).`);
process.exit(failed === phones.length ? 1 : 0);
