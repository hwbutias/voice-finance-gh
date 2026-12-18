/**
 * Feature-use counts (decision 11: free during the pilot, measuring use).
 *
 *   POST /usage   { area }   count one use of a feature area by the signed-in user
 *
 * Counts only; nothing about the payment, the amount or what was said.
 */

import { z } from "zod";
import { FEATURE_AREAS, recordFeatureUse, type Database } from "../db/index.js";
import { json, problem, Router, signedIn, type Authenticate, type Handler } from "./http.js";

export type UsageDeps = { db: Database; authenticate: Authenticate; now?: () => Date };

const Body = z.object({ area: z.enum(FEATURE_AREAS) }).strict();

export function createUsageApi(deps: UsageDeps): Handler {
  const now = deps.now ?? (() => new Date());
  const signed = signedIn(deps.authenticate);
  return new Router()
    .add(
      "POST",
      "/usage",
      signed(async (request, _p, userId) => {
        const body = Body.safeParse(request.body);
        if (!body.success) return problem(400, "invalid_request", "Unknown feature area.");
        recordFeatureUse(deps.db, userId, body.data.area, now());
        return json(200, { counted: true });
      }),
    )
    .handler();
}
