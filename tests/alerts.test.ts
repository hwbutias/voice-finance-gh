import { describe, expect, it } from "vitest";
import { alertPhones, alertText } from "../src/server/alerts.js";

describe("timed-job alerts", () => {
  it("reads the team's phones, skipping duplicates and reporting unreadable ones", () => {
    expect(alertPhones("024 400 1250, +233244001250, 0558800487, hello")).toEqual({ phones: ["+233244001250", "+233558800487"], bad: ["hello"] });
    expect(alertPhones(undefined)).toEqual({ phones: [], bad: [] });
  });

  it("says what the daily review's exit code means, and where to look", () => {
    expect(alertText("voice-finance-hubtel-review.service", 2)).toBe(
      "Voice Finance server: Daily Hubtel review: payments need the team today. Read: journalctl -u voice-finance-hubtel-review.service -n 50",
    );
    expect(alertText("voice-finance-hubtel-review.service", 3)).toMatch(/couldn't be checked with Hubtel/);
    expect(alertText("voice-finance-hubtel-review.service", 1)).toMatch(/the review itself failed/);
  });

  it("names other jobs, and an unknown exit code plainly", () => {
    expect(alertText("voice-finance-restore-check.service", 1)).toBe("Voice Finance server: Weekly restore drill: failed (exit 1). Read: journalctl -u voice-finance-restore-check.service -n 50");
    expect(alertText("voice-finance-offsite.service", null)).toMatch(/Nightly off-site backup copy: failed\./);
  });

  it("is short, and holds nothing but the job and the code", () => {
    const text = alertText("voice-finance-hubtel-review.service", 3);
    expect(text.length).toBeLessThanOrEqual(240);
    expect(text).not.toMatch(/\+?233\d{9}|GH₵/);
  });
});
