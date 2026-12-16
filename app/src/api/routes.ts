/** ROUTE-001: the routes the API returns (POST /payments/routes, /bills/routes), as the app's Route. */
import { pesewas } from "../../../src/money.js";
import type { Route } from "../../../src/routing.js";

export type RouteRow = {
  account_id: string;
  name: string;
  available_minor: number | null;
  fee_minor: number | null;
  total_minor: number | null;
  arrival: Route["arrival"];
  status: Route["status"];
  is_default: boolean;
  recommended: boolean;
};

const money = (n: number | null) => (n === null ? null : pesewas(n));

export const toRoute = (x: RouteRow): Route => ({
  accountId: x.account_id,
  name: x.name,
  available: money(x.available_minor),
  fee: money(x.fee_minor),
  total: money(x.total_minor),
  arrival: x.arrival,
  status: x.status,
  isDefault: x.is_default,
  recommended: x.recommended,
});
