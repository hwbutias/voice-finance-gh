/**
 * Total balance across connected accounts (PRD §15 UNI-02, §17.1).
 *
 * Rule: never present an incomplete total as complete. If any account's
 * balance could not be retrieved, the summary says so and names it, and the
 * UI must show that the total is partial.
 */

import { add, ZERO, type Pesewas } from "./money.js";

export type AccountBalance =
  | {
      accountId: string;
      displayName: string;
      status: "available";
      balance: Pesewas;
      /** When the provider reported this balance (ISO time). */
      asOf: string;
    }
  | {
      accountId: string;
      displayName: string;
      status: "unavailable";
      reason: string;
    };

export type BalanceSummary = {
  /** Sum of the balances we could retrieve. */
  total: Pesewas;
  /** True only if every account's balance was retrieved. */
  complete: boolean;
  /** Display names of accounts left out of the total. */
  unavailable: string[];
  /** The oldest timestamp among included balances: the total is "as of" this time. */
  asOf: string | null;
};

export function summarizeBalances(accounts: readonly AccountBalance[]): BalanceSummary {
  let total = ZERO;
  let asOf: string | null = null;
  const unavailable: string[] = [];

  for (const account of accounts) {
    if (account.status === "available") {
      total = add(total, account.balance);
      if (asOf === null || account.asOf < asOf) asOf = account.asOf;
    } else {
      unavailable.push(account.displayName);
    }
  }

  return { total, complete: unavailable.length === 0, unavailable, asOf };
}
