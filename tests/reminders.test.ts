import { describe, expect, it } from "vitest";
import { checkReminder, nextDueDate, reminderDue } from "../src/reminders.js";

const at = (iso: string) => new Date(`${iso}T09:00:00Z`);

describe("bill reminder dates", () => {
  it("next due date: this month if not passed yet, else next month (and across the year)", () => {
    expect(nextDueDate(18, at("2026-12-16"))).toBe("2026-12-18");
    expect(nextDueDate(16, at("2026-12-16"))).toBe("2026-12-16");
    expect(nextDueDate(5, at("2026-12-16"))).toBe("2027-01-05");
    expect(nextDueDate(28, at("2027-02-01"))).toBe("2027-02-28");
  });
  it("reminds from N days before up to the due day", () => {
    const r = { dueDay: 18, daysBefore: 3 };
    expect(reminderDue(r, at("2026-12-14"))).toBeNull();
    expect(reminderDue(r, at("2026-12-15"))).toBe("2026-12-18");
    expect(reminderDue(r, at("2026-12-18"))).toBe("2026-12-18");
    expect(reminderDue(r, at("2026-12-19"))).toBeNull();
    // Across a month end: due on the 2nd, remind 5 days before.
    expect(reminderDue({ dueDay: 2, daysBefore: 5 }, at("2026-12-29"))).toBe("2027-01-02");
    expect(reminderDue({ dueDay: 10, daysBefore: 0 }, at("2026-12-10"))).toBe("2026-12-10");
  });
  it("only days 1-28 and the offered lead times", () => {
    expect(checkReminder({ dueDay: 28, daysBefore: 7 }).ok).toBe(true);
    expect(checkReminder({ dueDay: 31, daysBefore: 3 }).ok).toBe(false);
    expect(checkReminder({ dueDay: 0, daysBefore: 3 }).ok).toBe(false);
    expect(checkReminder({ dueDay: 10, daysBefore: 4 }).ok).toBe(false);
  });
});
