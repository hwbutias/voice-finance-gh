/**
 * The daily Hubtel review (docs/HUBTEL.md, docs/GO-LIVE.md). On the server, with its settings:
 *
 *   npm run hubtel:review
 *
 * 1. Payments the team must handle by hand: the sender's money was collected but the payout was
 *    refused, unclear, or for a different amount.
 * 2. Payments that ended in the app without a payout (cancelled, declined, expired) in the last
 *    14 days: their collections are checked with Hubtel (read-only). One Hubtel collected anyway
 *    is added to list 1, so the money is returned.
 *
 *    Also flagged: a payout asked of Hubtel for a payment that ended in the app.
 * 3. Payments still waiting for approval after a day (the server stops checking them then).
 * 4. Callbacks from Hubtel that match no payment here (last 14 days): ask Hubtel about them.
 *
 * Shows our transaction ID, the reason and both Hubtel references. Never prints keys; phone
 * numbers are shortened. Nothing is refunded or changed automatically: the team decides.
 */
import { existsSync } from "node:fs";
import { openDatabase } from "../db/index.js";
import { liveServicesFromEnv } from "../server/live.js";
import { HubtelProvider } from "./hubtel.js";
import { hubtelEndedWithoutPayout, hubtelPaymentsToReview, hubtelPayoutAfterEnd, hubtelStillAwaitingApproval, hubtelUnmatchedCallbacks, sqliteHubtelPaymentStore } from "./hubtel-store.js";

const dbPath = process.env.VF_DB ?? "data/live.db";
if (!existsSync(dbPath)) {
  console.error(`No database at ${dbPath} (set VF_DB).`);
  process.exit(1);
}
const db = openDatabase(dbPath);
const store = sqliteHubtelPaymentStore(db);

const services = await liveServicesFromEnv(process.env, db);
const hubtel = services.providers.hubtel?.adapter;
let notChecked = 0;
if (hubtel instanceof HubtelProvider) {
  const ended = hubtelEndedWithoutPayout(db, new Date(Date.now() - 14 * 24 * 3600_000));
  let unclear = 0;
  for (const id of ended) {
    const state = await hubtel.collectionState(id);
    if (state === "Paid") store.flag(id, "collected_after_end: Hubtel collected after the payment ended in the app; return it");
    if (state === null) unclear += 1;
  }
  notChecked = unclear;
  console.log(`Checked ${ended.length} ended payment(s) with Hubtel${unclear ? `; ${unclear} couldn't be checked (try again later)` : ""}.`);
} else {
  console.log("Hubtel settings aren't complete here, so ended payments weren't checked with Hubtel.");
}

// A payout asked of Hubtel for a payment that ended in the app: the records disagree.
for (const id of hubtelPayoutAfterEnd(db)) store.flag(id, "payout_after_end: the payout was asked of Hubtel but the payment ended in the app; check it in Hubtel's dashboard");

const short = (msisdn: string) => `${msisdn.slice(0, 5)}…${msisdn.slice(-3)}`;
const rows = hubtelPaymentsToReview(db);
if (rows.length === 0) console.log("Nothing to review.");
for (const row of rows) {
  const p = store.get(row.transactionId);
  console.log(
    [
      `Payment ${row.transactionId} (since ${row.since})`,
      `  why: ${row.reason}`,
      p ? `  sender ${short(p.payerMsisdn)}, recipient ${short(p.payeeMsisdn)}, amount GH₵${(p.quote.amount / 100).toFixed(2)}, total GH₵${(p.quote.total / 100).toFixed(2)}` : "",
      p ? `  Hubtel references: collection ${p.collectRef}, payout ${p.payoutRef}` : "",
    ]
      .filter(Boolean)
      .join("\n"),
  );
}

const waiting = hubtelStillAwaitingApproval(db, new Date(Date.now() - 24 * 3600_000));
if (waiting.length) console.log(`\nStill waiting for approval after a day (${waiting.length}); check each with Hubtel:`);
for (const w of waiting) console.log(`  Payment ${w.transactionId} (since ${w.since}), collection ${store.get(w.transactionId)?.collectRef ?? "?"}`);

const unmatched = hubtelUnmatchedCallbacks(db, new Date(Date.now() - 14 * 24 * 3600_000));
if (unmatched.length) console.log(`\nCallbacks from Hubtel that match no payment here (${unmatched.length}); ask Hubtel about them:`);
for (const c of unmatched) console.log(`  ${c.receivedAt} ${c.kind} reference ${c.clientReference ?? "(none)"} code ${c.responseCode ?? "(none)"}`);

// Exit codes (docs/GO-LIVE.md §7; the timer's alert reads them): 0 nothing to do; 2 the team
// must act on the lists above; 3 some payments couldn't be checked with Hubtel (run again
// later); 1 the review itself failed (a crash).
process.exit(rows.length + waiting.length + unmatched.length > 0 ? 2 : notChecked > 0 ? 3 : 0);
