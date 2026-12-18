/**
 * Hubtel payments the team must handle by hand (docs/HUBTEL.md): the sender's money was
 * collected but the payout was refused, unclear, or for a different amount. On the server:
 *
 *   npm run hubtel:review
 *
 * Lists our transaction ID, the reason, and both ClientReferences to look up in Hubtel's
 * dashboard. Never prints keys. Phone numbers are shortened.
 */
import { existsSync } from "node:fs";
import { openDatabase } from "../db/index.js";
import { hubtelPaymentsToReview, sqliteHubtelPaymentStore } from "./hubtel-store.js";

const dbPath = process.env.VF_DB ?? "data/live.db";
if (!existsSync(dbPath)) {
  console.error(`No database at ${dbPath} (set VF_DB).`);
  process.exit(1);
}
const db = openDatabase(dbPath);
const store = sqliteHubtelPaymentStore(db);
const rows = hubtelPaymentsToReview(db);
const short = (msisdn: string) => `${msisdn.slice(0, 5)}…${msisdn.slice(-3)}`;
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
