/**
 * Browser tests of REAL MODE (e2e/live.spec.ts). Not part of the product.
 *
 * The real-mode API (src/server/live.ts) and the real-mode app build (VITE_LIVE=1, app/dist-live),
 * served the way `VF_MODE=live npm start` serves them, with no site password. Only two things are
 * test stand-ins, because the real ones need a Hubtel account:
 *  - the SMS service: texts are kept here and read back by the test (/__test/sms);
 *  - one provider: the test answers its "approve on your phone" prompts (/__test/approve-*).
 */
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { openDatabase } from "../dist/src/db/index.js";
import { sessionAuthenticator } from "../dist/src/server/auth.js";
import { createLiveApi } from "../dist/src/server/live.js";
import { createSite } from "../dist/src/server/site.js";
import { assistantAndSpeech } from "../dist/src/server/setup.js";
import { MockProvider } from "../dist/src/provider/mock.js";
import { DEMO_PROVIDERS } from "../dist/src/provider/demo-data.js";

const port = Number(process.env.PORT ?? 4310);
const db = openDatabase(join(tmpdir(), `vf-e2e-live-${Date.now()}.db`));
const texts = new Map();
const sms = { name: "e2e SMS stand-in", send: async (to, text) => void texts.set(to, text) };
/** The test stand-in, worded as a real provider words its prompt (its own text says "DEMO ONLY"). */
class StandInProvider extends MockProvider {
  async linkAccount(request) {
    const r = await super.linkAccount(request);
    if (r.ok) r.value.instructions = "Approve the request to link this account on your phone. Never share your PIN.";
    return r;
  }
  async initiateAuthorisation(request) {
    const r = await super.initiateAuthorisation(request);
    if (r.ok) r.value.instructions = "Enter your PIN on your phone's prompt to approve. Never share your PIN.";
    return r;
  }
}
const mtn = new StandInProvider(DEMO_PROVIDERS[0]);
// The assistant and speech exactly as real mode sets them up (no AI key here: the keyword rules).
const { interpreter, transcriber, synthesizer } = assistantAndSpeech(process.env);
const { handler } = createLiveApi(db, sessionAuthenticator(db), { sms, providers: { "mtn-momo": { adapter: mtn, fee: () => 0 } } }, {
  env: { VF_INVITED_PHONES: "0244001250" },
  interpreter,
  transcriber,
  synthesizer,
});
const site = createSite({ password: null, distDir: resolve("app/dist-live"), handler });

const reply = (res, status, body) => {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
};

createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  if (url.pathname === "/__test/sms") return reply(res, 200, { text: texts.get(url.searchParams.get("to")) ?? null });
  if (url.pathname === "/__test/approve-link" && req.method === "POST") {
    const row = db.prepare("SELECT provider_link_id FROM account_link_requests WHERE status = 'waiting' ORDER BY created_at DESC LIMIT 1").get();
    if (!row) return reply(res, 404, { error: "no_link" });
    mtn.approveLink(row.provider_link_id);
    return reply(res, 200, { approved: true });
  }
  if (url.pathname === "/__test/approve-payment" && req.method === "POST") {
    const row = db.prepare("SELECT authorisation_id FROM transaction_provider_context WHERE authorisation_id IS NOT NULL ORDER BY updated_at DESC LIMIT 1").get();
    if (!row) return reply(res, 404, { error: "no_payment" });
    mtn.approveAuthorisation(row.authorisation_id);
    return reply(res, 200, { approved: true });
  }
  void site(req, res);
}).listen(port, "127.0.0.1", () => console.log(`Real-mode test server on ${port}`));
