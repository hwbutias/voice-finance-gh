/**
 * Alerts for the server's timed jobs (docs/GO-LIVE.md §7): when one fails, systemd starts
 * `voice-finance-alert@<job>.service`, which texts the team (VF_ALERT_PHONES) with Hubtel SMS.
 * The text names the job, what the exit code means and where to look. Never customer data.
 */
import { normalizeGhanaPhone } from "../phone.js";

/** The team's phones for alerts: comma-separated Ghana numbers. Unreadable entries are reported. */
export function alertPhones(raw: string | undefined): { phones: string[]; bad: string[] } {
  const phones: string[] = [];
  const bad: string[] = [];
  for (const entry of (raw ?? "").split(",").map((x) => x.trim()).filter(Boolean)) {
    const p = normalizeGhanaPhone(entry);
    if (p.ok) phones.push(p.phone.e164);
    else bad.push(entry);
  }
  return { phones: [...new Set(phones)], bad };
}

const JOBS: Record<string, { name: string; codes?: Record<number, string> }> = {
  "voice-finance-hubtel-review.service": {
    name: "Daily Hubtel review",
    codes: {
      1: "the review itself failed",
      2: "payments need the team today",
      3: "some payments couldn't be checked with Hubtel; it runs again tomorrow, or run it by hand",
    },
  },
  "voice-finance-restore-check.service": { name: "Weekly restore drill" },
  "voice-finance-offsite.service": { name: "Nightly off-site backup copy" },
};

/** The alert text for a failed job (short enough for one or two SMS). */
export function alertText(unit: string, exitCode: number | null): string {
  const job = JOBS[unit];
  const name = job?.name ?? unit.replace(/[^\w.@-]/g, "").slice(0, 60);
  const meaning = exitCode !== null ? job?.codes?.[exitCode] : undefined;
  const what = meaning ?? (exitCode !== null ? `failed (exit ${exitCode})` : "failed");
  return `Voice Finance server: ${name}: ${what}. Read: journalctl -u ${unit.replace(/[^\w.@-]/g, "").slice(0, 60)} -n 50`;
}
