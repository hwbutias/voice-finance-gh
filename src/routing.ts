/**
 * Cheapest-route payments (PRD ROUTE-001, §21.2).
 *
 * For one payment (who and how much), every account the user could pay from is
 * asked for a quote by its own provider. The routes are then compared on what
 * the PRD lists: the fee, the balance (amount plus fee must fit), whether the
 * provider answers, the provider's per-payment limit, how soon the money
 * arrives, and the user's own preference (their default account wins a tie).
 *
 * This only ranks and recommends. The account actually used is always shown
 * to the user before they approve, and it is never switched without them.
 */

import { add, subtract, type Pesewas } from "./money.js";
import type { Arrival, ProviderError } from "./provider/types.js";

/** What one account's provider said when asked to quote this payment. */
export type RouteInput = {
  accountId: string;
  name: string;
  /** null: the balance couldn't be read. */
  available: Pesewas | null;
  quote: { ok: true; fee: Pesewas; arrival: Arrival | null } | { ok: false; error: ProviderError };
  isDefault: boolean;
};

/**
 * ok: can pay. insufficient: amount plus fee is more than the balance.
 * over_limit: more than this account may send at once. unavailable: the
 * provider didn't answer. not_possible: the provider can't pay this person or
 * account from here (e.g. the number isn't registered with it).
 */
export type RouteStatus = "ok" | "insufficient" | "over_limit" | "unavailable" | "not_possible";

export type Route = {
  accountId: string;
  name: string;
  available: Pesewas | null;
  /** Known only when the provider quoted it. */
  fee: Pesewas | null;
  total: Pesewas | null;
  arrival: Arrival | null;
  status: RouteStatus;
  isDefault: boolean;
  /** The one to suggest: the first usable route after sorting. */
  recommended: boolean;
};

/** A cheaper route is only worth mentioning if it saves at least this much (GH₵0.50). */
export const MIN_SAVING = 50 as Pesewas;

const STATUS_ORDER: Record<RouteStatus, number> = { ok: 0, insufficient: 1, over_limit: 2, not_possible: 3, unavailable: 4 };

function statusOf(input: RouteInput): RouteStatus {
  if (input.quote.ok) return "ok";
  switch (input.quote.error) {
    case "insufficient_funds":
      return "insufficient";
    case "over_limit":
      return "over_limit";
    case "provider_unavailable":
      return "unavailable";
    default:
      return "not_possible";
  }
}

/**
 * Routes best first: usable ones by fee, then faster arrival, then the default
 * account, then the larger balance, then name. Unusable ones follow, so the
 * user can see why an account wasn't suggested.
 */
export function compareRoutes(inputs: readonly RouteInput[], amount: Pesewas): Route[] {
  const routes = inputs.map((input): Omit<Route, "recommended"> => {
    const fee = input.quote.ok ? input.quote.fee : null;
    return {
      accountId: input.accountId,
      name: input.name,
      available: input.available,
      fee,
      total: fee === null ? null : add(amount, fee),
      arrival: input.quote.ok ? input.quote.arrival : null,
      status: statusOf(input),
      isDefault: input.isDefault,
    };
  });
  routes.sort(
    (a, b) =>
      STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
      (a.fee ?? 0) - (b.fee ?? 0) ||
      arrivalRank(a.arrival) - arrivalRank(b.arrival) ||
      Number(b.isDefault) - Number(a.isDefault) ||
      (b.available ?? -1) - (a.available ?? -1) ||
      a.name.localeCompare(b.name),
  );
  return routes.map((r, i) => ({ ...r, recommended: i === 0 && r.status === "ok" }));
}

const arrivalRank = (a: Arrival | null) => (a === "instant" ? 0 : a === "within_minutes" ? 1 : 2);

/** The recommended route, if it is usable and saves at least MIN_SAVING over paying from accountId. */
export function cheaperRoute(routes: readonly Route[], accountId: string): { route: Route; saving: Pesewas } | null {
  const best = routes.find((r) => r.recommended);
  const current = routes.find((r) => r.accountId === accountId);
  if (!best || best.accountId === accountId || best.fee === null) return null;
  if (!current || current.status !== "ok" || current.fee === null) return null;
  const saving = subtract(current.fee, best.fee);
  return saving >= MIN_SAVING ? { route: best, saving } : null;
}

/** How many routes could actually be used. */
export const usableRoutes = (routes: readonly Route[]) => routes.filter((r) => r.status === "ok").length;
