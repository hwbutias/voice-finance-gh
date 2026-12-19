/**
 * npm run sms:check: checks the Arkesel SMS settings without sending anything (key accepted,
 * SMS and main balance). `npm run sms:check -- --send 024XXXXXXX` sends ONE real test text to
 * that number: run it only with the owner's approval. Never prints the key.
 */
import { arkeselSms } from "./arkesel.js";
import { normalizeGhanaPhone } from "../phone.js";

const env = process.env;
const missing = ["ARKESEL_API_KEY", "ARKESEL_SENDER"].filter((k) => !(env[k] ?? "").trim());
if (missing.length) {
  console.error(`Not set: ${missing.join(", ")}. Add them to the server's settings (Render: Environment).`);
  process.exit(2);
}
try {
  const sms = arkeselSms({ apiKey: env.ARKESEL_API_KEY!, sender: env.ARKESEL_SENDER! });
  const balance = await sms.balance();
  console.log(`Arkesel: key accepted. SMS balance ${balance.sms}, main balance ${balance.main}. Sender ID: ${env.ARKESEL_SENDER}.`);
  const t = process.argv.indexOf("--test-send");
  if (t > 0) {
    const phone = normalizeGhanaPhone(process.argv[t + 1] ?? "");
    if (!phone.ok) throw new Error("--test-send needs a Ghana mobile number.");
    await sms.send(phone.phone.e164, "Voice Finance: this is a test message. No action needed.", { sandbox: true });
    console.log("Arkesel accepted a free test send (sandbox): sender ID and number are fine. Nothing was delivered or charged; it shows in your Arkesel SMS history.");
  }
  const i = process.argv.indexOf("--send");
  if (i > 0) {
    const phone = normalizeGhanaPhone(process.argv[i + 1] ?? "");
    if (!phone.ok) throw new Error("--send needs a Ghana mobile number.");
    await sms.send(phone.phone.e164, "Voice Finance: this is a test message. No action needed.");
    console.log("Test text sent. Check that phone.");
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
