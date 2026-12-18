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
 * Shows our transaction ID, the reason and both Hubtel references. Never prints keys; phone
 * numbers are shortened.
 */
import { existsSync } from "node:fs";
import { openDatabase } from "../db/index.js";
import { liveServicesFromEnv } from "../server/live.js";
import { HubtelProvider } from "./hubtel.js";
import { hubtelEndedWithoutPayout, hubtelPaymentsToReview, sqliteHubtelPaymentStore } from "./hubtel-store.js";

const dbPath = process.env.VF_DB ?? "data/live.db";
if (!existsSync(dbPath)) {
  console.error(`No database at ${dbPath} (set VF_DB).`);
  process.exit(1);
}
const db = openDatabase(dbPath);
const store = sqliteHubtelPaymentStore(db);

const services = await liveServicesFromEnv(process.env, db);
const hubtel = services.providers.hubtel?.adapter;
if (hubtel instanceof HubtelProvider) {
  const ended = hubtelEndedWithoutPayout(db, new Date(Date.now() - 14 * 24 * 3600_000));
  let unclear = 0;
  for (const id of ended) {
    const state = await hubtel.collectionState(id);
    if (state === "Paid") store.flag(id, "collected_after_end: Hubtel collected after the payment ended in the app; return it");
    if (state === null) unclear += 1;
  }
  console.log(`Checked ${ended.length} ended payment(s) with Hubtel${unclear ? `; ${unclear} couldn't be checked (try again later)` : ""}.`);
} else {
  console.log("Hubtel settings aren't complete here, so ended payments weren't checked with Hubtel.");
}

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
