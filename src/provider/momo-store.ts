/** MTN MoMo payments in progress, kept in the app's database so a restart doesn't lose them. */

import type { Database } from "../db/index.js";
import type { MomoPayment, MomoPaymentStore } from "./mtn-momo.js";

export function sqliteMomoPaymentStore(db: Database, now: () => Date = () => new Date()): MomoPaymentStore {
  const insert = db.prepare(
    `INSERT INTO momo_payments (transaction_id, payout_ref, payment_json, created_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(transaction_id) DO UPDATE SET payment_json = excluded.payment_json`,
  );
  const byTx = db.prepare("SELECT payment_json FROM momo_payments WHERE transaction_id = ?");
  const byPayout = db.prepare("SELECT payment_json FROM momo_payments WHERE payout_ref = ?");
  const read = (row: unknown): MomoPayment | undefined =>
    row ? (JSON.parse((row as { payment_json: string }).payment_json) as MomoPayment) : undefined;
  return {
    save(p) {
      insert.run(p.transactionId, p.payoutRef, JSON.stringify(p), now().toISOString());
    },
    get: (id) => read(byTx.get(id)),
    getByPayout: (ref) => read(byPayout.get(ref)),
  };
}
