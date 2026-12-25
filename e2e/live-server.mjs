/**
 * Browser tests of REAL MODE (e2e/live.spec.ts). Not part of the product.
 *
 * The real-mode API (src/server/live.ts) and the real-mode app build (VITE_LIVE=1, app/dist-live),
 * served the way `VF_MODE=live npm start` serves them, with no site password. The payment provider
 * is the real Hubtel adapter (src/provider/hubtel.ts); only Hubtel itself is faked, in-process,
 * answering with the example replies from Hubtel's documentation (docs/hubtel/). The SMS
 * service is a stand-in too. The test plays the person's phone:
 *  - reads the sign-in text (/__test/sms);
 *  - approves the payment prompt (/__test/approve-payment: the collection becomes "Paid").
 */
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { openDatabase } from "../dist/src/db/index.js";
import { sessionAuthenticator } from "../dist/src/server/auth.js";
import { createLiveApi } from "../dist/src/server/live.js";
import { createSite } from "../dist/src/server/site.js";
import { assistantAndSpeech } from "../dist/src/server/setup.js";
import { HubtelProvider } from "../dist/src/provider/hubtel.js";
import { sqliteHubtelPaymentStore } from "../dist/src/provider/hubtel-store.js";

const port = Number(process.env.PORT ?? 4310);
const db = openDatabase(join(tmpdir(), `vf-e2e-live-${Date.now()}.db`));
const texts = new Map();
const sms = { name: "e2e SMS stand-in", send: async (to, text) => void texts.set(to, text) };

/** A fake Hubtel: the documented replies (companion examples), with a little state. */
const WALLETS = { "233244001250": ["mtn-gh", "AKUA MENSAH"], "233558800487": ["mtn-gh", "AMA MENSAH"] };
const collections = new Map(); // ClientReference -> { amount, status }
const payouts = new Map(); // ClientReference -> amount
let lastCollection = null;
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
async function fakeHubtel(input, init = {}) {
  const url = new URL(String(input));
  const body = init.body ? JSON.parse(String(init.body)) : null;
  if (url.host === "rnv.hubtel.com") {
    const wallet = WALLETS[url.searchParams.get("customerMsisdn")];
    const registered = wallet && wallet[0] === url.searchParams.get("channel");
    return json({ message: "Success", responseCode: "0000", data: registered ? { isRegistered: true, name: wallet[1], status: "active", profile: "Subscriber" } : { isRegistered: false } });
  }
  if (url.host === "rmp.hubtel.com") {
    collections.set(body.ClientReference, { amount: body.Amount, status: "Unpaid" });
    lastCollection = body.ClientReference;
    return json({ Message: "Transaction pending. Expect callback request for final state", ResponseCode: "0001", Data: { TransactionId: "a1c9", ClientReference: body.ClientReference, Amount: body.Amount, Charges: 0, AmountAfterCharges: body.Amount, AmountCharged: body.Amount, DeliveryFee: 0 } });
  }
  if (url.host === "api-txnstatus.hubtel.com") {
    const ref = url.searchParams.get("clientReference");
    const c = collections.get(ref);
    if (!c) return json({ message: "Not found" }, 404);
    return json({ message: "Successful", responseCode: "0000", data: { status: c.status, transactionId: "7fd0", paymentMethod: "mobilemoney", clientReference: ref, amount: c.amount, charges: 0, amountAfterCharges: c.amount } });
  }
  if (url.host === "smp.hubtel.com") {
    payouts.set(body.ClientReference, body.Amount);
    return json({ ResponseCode: "0001", Data: { AmountDebited: 0, TransactionId: "8a54", Description: "Your request has been accepted. We will notify you when the transaction is completed.", ClientReference: body.ClientReference, Amount: body.Amount, Charges: 0 } });
  }
  if (url.host === "smrsc.hubtel.com") {
    const ref = url.searchParams.get("clientReference");
    if (!payouts.has(ref)) return json({ ResponseCode: "notfound" }, 404);
    return json({ ResponseCode: "success", Data: { TransactionId: "09f8", Amount: payouts.get(ref), Fees: 0, ClientReference: ref, Channel: "mtn-gh", transactionStatus: "success" } });
  }
  throw new Error(`The fake Hubtel doesn't know ${url.host}`);
}

// The agreed fee in this test: 10% (so the fee is visible). Real mode reads it from HUBTEL_FEE.
const fee = (amount) => Math.ceil(amount / 10);
const hubtel = new HubtelProvider({
  apiId: "test-id",
  apiKey: "test-key",
  collectionAccount: "2020001",
  disbursementAccount: "2020002",
  publicUrl: "https://pay.example.com",
  fee,
  fetch: fakeHubtel,
  store: sqliteHubtelPaymentStore(db),
});
// The assistant and speech exactly as real mode sets them up (no AI key here: the keyword rules).
const { interpreter, transcriber, synthesizer } = assistantAndSpeech(process.env);
const { handler, callbacksSettled } = createLiveApi(db, sessionAuthenticator(db), { sms, providers: { hubtel: { adapter: hubtel, fee } } }, {
  env: { VF_INVITED_PHONES: "0244001250,0208000111,0244001260,0244001270,0244001280,0244001290" }, // the second and third have no wallet linked: MTN's own menu; the fourth: wallet tests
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
  if (url.pathname === "/__test/payouts") return reply(res, 200, { count: payouts.size });
  if (url.pathname === "/__test/sms") return reply(res, 200, { text: texts.get(url.searchParams.get("to")) ?? null });
  if (url.pathname === "/__test/approve-payment" && req.method === "POST") {
    if (!lastCollection) return reply(res, 404, { error: "no_payment" });
    collections.get(lastCollection).status = "Paid";
    // As Hubtel does: post the final result (0000) to the callback address, from its documented IP.
    void handler({
      method: "POST",
      path: "/hubtel/callback/receive",
      headers: { "x-forwarded-for": "18.202.122.131", "content-type": "application/json" },
      query: {},
      body: { ResponseCode: "0000", Message: "success", Data: { ClientReference: lastCollection, Amount: collections.get(lastCollection).amount, TransactionId: "a1c9" } },
    })
      .then(() => callbacksSettled())
      .then(() => reply(res, 200, { approved: true }));
    return;
  }
  void site(req, res);
}).listen(port, "127.0.0.1", () => console.log(`Real-mode test server on ${port}`));
