import { describe, expect, it } from "vitest";
import { LocalNotifications } from "../notifications/store";
import { noticeText } from "../notifications/text";
import { BillsFlow, LocalBills } from "./store";

const memory = () => {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
};

describe("bill reminders in the in-browser demo", () => {
  it("set on a saved biller, due once per due date, turned off", async () => {
    const backend = new LocalBills(memory(), () => new Date("2026-12-16T09:00:00Z"));
    const flow = new BillsFlow(backend);
    const saved = await backend.save("ecg-prepaid", "01234567890", "Home light");
    expect(saved.ok && saved.value.reminder).toBeNull();
    await flow.load();
    const id = saved.ok ? saved.value.id : "";
    expect(await flow.setReminder(id, { dueDay: 18, daysBefore: 3 })).toBe(true);
    expect(flow.getState().saved[0]!.reminder).toEqual({ dueDay: 18, daysBefore: 3, nextDue: "2026-12-18" });
    expect(await flow.setReminder(id, { dueDay: 30, daysBefore: 3 })).toBe(false);
    expect(flow.getState().error).toContain("1 to 28");

    const due = backend.dueReminders();
    expect(due.map((d) => [d.saved.nickname, d.dueDate])).toEqual([["Home light", "2026-12-18"]]);
    expect(backend.dueReminders()).toEqual([]); // once only

    expect(await flow.setReminder(id, null)).toBe(true);
    expect(flow.getState().saved[0]!.reminder).toBeNull();
  });

  it("the reminder notice only reminds, and opening it picks the saved biller", async () => {
    const notices = new LocalNotifications();
    notices.addCheck(() => notices.push("bill_due", { saved_biller_id: "s1", counterparty: "Home light", reference_masked: "••• 7890", due_date: "2026-12-18" }));
    await notices.load();
    const n = notices.getState().items[0]!;
    expect(noticeText(n, true)).toEqual({ title: "Bill due Fri 18 Dec", body: "Home light (••• 7890) is due Fri 18 Dec. Tap to pay it; you'll confirm and approve it as usual." });

    const backend = new LocalBills(memory());
    const saved = await backend.save("ecg-prepaid", "01234567890");
    const flow = new BillsFlow(backend);
    flow.openSaved(saved.ok ? saved.value.id : "");
    await flow.load();
    expect(flow.getState()).toMatchObject({ step: "details", billerId: "ecg-prepaid" });
  });
});
