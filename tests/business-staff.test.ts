/** BIZ-001 employee permissions: who may do what, and the staff list rules. */
import { describe, expect, it } from "vitest";
import { addStaff, BUSINESS_ACTIONS, can, MAX_STAFF, removeStaff, type StaffMember } from "../src/business-staff.js";
import { demoBusiness, demoStaffId } from "../src/business-demo.js";
import { recordEntry } from "../src/business.js";
import { pesewas } from "../src/money.js";

const now = new Date("2026-12-16T10:00:00Z");
const input = (over: Partial<Parameters<typeof addStaff>[1]> = {}) => ({ id: "s1", name: " Kofi   Boateng ", phone: "020 555 0101", role: "clerk", now, ownerPhoneE164: "+233244123456", ...over });

describe("roles", () => {
  it("the owner may do everything", () => {
    for (const a of BUSINESS_ACTIONS) expect(can("owner", a)).toBe(true);
  });
  it("a Sales clerk may only record and see their own records", () => {
    expect(BUSINESS_ACTIONS.filter((a) => can("clerk", a))).toEqual(["record", "see_own_records"]);
  });
});

describe("adding staff", () => {
  it("tidies the name and keeps the number in full form", () => {
    const r = addStaff([], input());
    expect(r).toEqual({ ok: true, value: { id: "s1", name: "Kofi Boateng", phoneE164: "+233205550101", role: "clerk", addedAt: now.toISOString(), removedAt: null } });
  });
  it("refuses a bad name, number or role", () => {
    expect(addStaff([], input({ name: "K" })).ok).toBe(false);
    expect(addStaff([], input({ phone: "12345" }))).toMatchObject({ ok: false, error: "invalid_phone" });
    expect(addStaff([], input({ role: "manager" }))).toMatchObject({ ok: false, error: "invalid_role" });
  });
  it("refuses the owner's own number: staff use their own phone", () => {
    expect(addStaff([], input({ phone: "024 412 3456" }))).toMatchObject({ ok: false, error: "own_number" });
  });
  it("refuses a number already on the staff, but allows it again after removal", () => {
    const first = addStaff([], input());
    if (!first.ok) throw new Error();
    expect(addStaff([first.value], input({ id: "s2", phone: "+233205550101" }))).toMatchObject({ ok: false, error: "duplicate_staff" });
    const gone = removeStaff(first.value, now);
    if (!gone.ok) throw new Error();
    expect(addStaff([gone.value], input({ id: "s2" })).ok).toBe(true);
  });
  it(`allows up to ${MAX_STAFF}`, () => {
    const many: StaffMember[] = Array.from({ length: MAX_STAFF }, (_, i) => ({ id: `m${i}`, name: `Staff ${i}`, phoneE164: `+2332055510${String(i).padStart(2, "0")}`, role: "clerk", addedAt: now.toISOString(), removedAt: null }));
    expect(addStaff(many, input({ phone: "0277000000" }))).toMatchObject({ ok: false, error: "too_many_staff" });
  });
});

describe("removing staff", () => {
  it("marks them removed once", () => {
    const m = addStaff([], input());
    if (!m.ok) throw new Error();
    const r = removeStaff(m.value, now);
    expect(r).toMatchObject({ ok: true, value: { removedAt: now.toISOString() } });
    if (!r.ok) throw new Error();
    expect(removeStaff(r.value, now)).toMatchObject({ ok: false, error: "already_removed" });
    expect(removeStaff(undefined, now)).toMatchObject({ ok: false, error: "not_found" });
  });
});

describe("who recorded it", () => {
  it("a record keeps the staff member who made it; the owner's have none", () => {
    const base = { kind: "sale" as const, amount: pesewas(1_000), category: "goods", method: "cash" as const, note: null, occurredOn: "2026-12-16", now };
    expect(recordEntry([], { ...base, id: "a" })).toMatchObject({ ok: true, value: { recordedBy: null } });
    expect(recordEntry([], { ...base, id: "b", recordedBy: "s1" })).toMatchObject({ ok: true, value: { recordedBy: "s1" } });
  });
  it("the demo has one Sales clerk who recorded two sales", () => {
    const demo = demoBusiness(now);
    expect(demo.staff).toHaveLength(1);
    expect(demo.staff[0]).toMatchObject({ role: "clerk", removedAt: null });
    expect(demo.entries.filter((e) => e.recordedBy === demoStaffId()).map((e) => e.amount)).toEqual([36_500, 18_000]);
  });
});
