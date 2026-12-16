/**
 * Payment receipts (PRD TXN-07, BILL-05, §41 "Successful payment → generate receipt").
 *
 * A receipt is issued once, only for a payment the provider confirmed as
 * successful, and never changes afterwards (it is a record of what happened).
 * It shows masked numbers only. Everything in this prototype is simulated, so
 * every receipt says DEMO.
 */

export type Receipt = {
  /** e.g. "RC-20261216-000001". */
  number: string;
  issued_at: string;
  transaction_id: string;
  kind: "transfer" | "bank_transfer" | "bill" | "cash_out" | "cash_in";
  amount_minor: number;
  fee_minor: number;
  total_minor: number;
  from: { name: string; masked: string } | null;
  /** Who was paid: the name the provider or biller gave, the masked number, and the network, bank or biller. */
  to: { name: string | null; masked: string | null; via: string | null };
  bill: { biller_name: string; reference_masked: string | null; bundle_label: string | null; token: string | null } | null;
  provider_reference: string | null;
  /** Cash with an agent (CASH-04, CASH-06): the agent and the reference the customer quoted. For cash_in, "from" is the wallet that received it. */
  cash: { kind: "cash_out" | "cash_in"; agent_code: string; agent_name: string; agent_area: string; customer_reference: string } | null;
  /** When the provider confirmed the payment. */
  completed_at: string;
  demo: true;
};

/** "RC-20261216-000042": the day it was issued (Accra time is UTC) and a running number. */
export function receiptNumber(sequence: number, issuedAt: string): string {
  return `RC-${issuedAt.slice(0, 10).replace(/-/g, "")}-${String(sequence).padStart(6, "0")}`;
}

/** The parts every caller knows; the receipt is built the same way on the server and in the in-browser demo. */
export type ReceiptParts = Omit<Receipt, "number" | "issued_at" | "kind" | "demo" | "total_minor" | "cash"> & { bank: boolean; cash?: Receipt["cash"] };

export function buildReceipt(parts: ReceiptParts, number: string, issuedAt: string): Receipt {
  const { bank, cash = null, ...rest } = parts;
  return {
    ...rest,
    cash,
    number,
    issued_at: issuedAt,
    kind: cash ? cash.kind : parts.bill ? "bill" : bank ? "bank_transfer" : "transfer",
    total_minor: parts.amount_minor + parts.fee_minor,
    demo: true,
  };
}
