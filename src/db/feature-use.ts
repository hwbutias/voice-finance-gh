/**
 * Decision 11 (pricing): the app is free during the pilot, and counts which feature areas each
 * account uses so later price interviews start from real use. Counts only: no amounts, names,
 * recipients or words spoken. Rows go after 12 months (retention rule "feature_use") and when
 * the account is closed. Staff see totals, never a single customer's counts.
 */

import type { Database } from "./database.js";

export const FEATURE_AREAS = ["home", "activity", "automation", "bills", "insights", "cash", "scan", "agent", "business", "assistant", "voice_twi"] as const;
export type FeatureArea = (typeof FEATURE_AREAS)[number];

export const isFeatureArea = (value: unknown): value is FeatureArea => typeof value === "string" && (FEATURE_AREAS as readonly string[]).includes(value);

/** One use of an area today (UTC, which is Ghana time). */
export function recordFeatureUse(db: Database, userId: string, area: FeatureArea, now: Date): void {
  db.prepare(
    `INSERT INTO feature_use (user_id, day, area, count) VALUES (?, ?, ?, 1)
     ON CONFLICT (user_id, day, area) DO UPDATE SET count = count + 1`,
  ).run(userId, now.toISOString().slice(0, 10), area);
}

/** Totals per area over the last `days` days: how many accounts used it, and how often. */
export function featureUseSummary(db: Database, now: Date, days: number) {
  const since = new Date(now.getTime() - (days - 1) * 86_400_000).toISOString().slice(0, 10);
  const rows = db
    .prepare("SELECT area, COUNT(DISTINCT user_id) AS accounts, SUM(count) AS uses FROM feature_use WHERE day >= ? GROUP BY area")
    .all(since) as Array<{ area: string; accounts: number; uses: number }>;
  const accounts = (db.prepare("SELECT COUNT(DISTINCT user_id) AS n FROM feature_use WHERE day >= ?").get(since) as { n: number }).n;
  return {
    days,
    accounts,
    areas: FEATURE_AREAS.map((area) => {
      const r = rows.find((x) => x.area === area);
      return { area, accounts: r?.accounts ?? 0, uses: r?.uses ?? 0 };
    }).sort((a, b) => b.accounts - a.accounts || b.uses - a.uses || a.area.localeCompare(b.area)),
  };
}
