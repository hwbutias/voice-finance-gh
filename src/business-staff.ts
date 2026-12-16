/**
 * Business mode employee permissions (BIZ-001).
 *
 * The owner adds staff by phone number with a role. Staff sign in with their own
 * number and one-time code, like anyone else: there are no shared logins, and
 * the app never asks for or keeps a PIN or password.
 *
 * Roles:
 *  - owner: everything.
 *  - clerk ("Sales clerk"): records sales and expenses, and sees only the
 *    records they made themselves. No totals, reports, invoices, customers,
 *    balances, exports or staff list, and no cancelling: a wrong record is
 *    cancelled by the owner, so the history stays honest.
 *
 * Removing someone takes effect on their next request. Their past records stay,
 * marked with who recorded them. Staff are never edited or deleted, only removed.
 *
 * Pure functions: data in, result out.
 */

import { normalizeGhanaPhone } from "./phone.js";

export const STAFF_ROLES = ["clerk"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];
export type BusinessRole = "owner" | StaffRole;

export const STAFF_NAME_MIN = 2;
export const STAFF_NAME_MAX = 60;
export const MAX_STAFF = 20;

export type StaffMember = { id: string; name: string; phoneE164: string; role: StaffRole; addedAt: string; removedAt: string | null };

export const BUSINESS_ACTIONS = ["record", "see_own_records", "see_all_records", "cancel_record", "see_totals", "invoices", "accounts", "manage_staff", "edit_profile"] as const;
export type BusinessAction = (typeof BUSINESS_ACTIONS)[number];

const CLERK_CAN: ReadonlySet<BusinessAction> = new Set(["record", "see_own_records"]);

/** What each role may do. The server checks this on every request. */
export const can = (role: BusinessRole, action: BusinessAction): boolean => role === "owner" || CLERK_CAN.has(action);

export type StaffError = "invalid_name" | "invalid_phone" | "invalid_role" | "own_number" | "duplicate_staff" | "too_many_staff" | "not_found" | "already_removed";
export type StaffResult<T> = { ok: true; value: T } | { ok: false; error: StaffError; message: string };

const fail = <T>(error: StaffError, message: string): StaffResult<T> => ({ ok: false, error, message });
const tidy = (text: string) => text.trim().replace(/\s+/g, " ");

export const activeStaff = (members: readonly StaffMember[]) => members.filter((m) => m.removedAt === null);

export type StaffInput = { id: string; name: string; phone: string; role: string; now: Date; ownerPhoneE164: string | null };

/** Check a new staff member against the business's current staff. Nothing is saved here. */
export function addStaff(members: readonly StaffMember[], input: StaffInput): StaffResult<StaffMember> {
  const name = tidy(input.name);
  if (name.length < STAFF_NAME_MIN || name.length > STAFF_NAME_MAX) return fail("invalid_name", `Enter a name of ${STAFF_NAME_MIN}–${STAFF_NAME_MAX} characters.`);
  const phone = normalizeGhanaPhone(input.phone);
  if (!phone.ok) return fail("invalid_phone", "Enter a Ghana mobile number, like 024 123 4567.");
  if (!(STAFF_ROLES as readonly string[]).includes(input.role)) return fail("invalid_role", "Choose a role.");
  if (phone.phone.e164 === input.ownerPhoneE164) return fail("own_number", "That's your own number. Staff sign in with their own phone.");
  const active = activeStaff(members);
  if (active.some((m) => m.phoneE164 === phone.phone.e164)) return fail("duplicate_staff", "Someone with this number is already on your staff.");
  if (active.length >= MAX_STAFF) return fail("too_many_staff", `You can have up to ${MAX_STAFF} staff.`);
  return { ok: true, value: { id: input.id, name, phoneE164: phone.phone.e164, role: input.role as StaffRole, addedAt: input.now.toISOString(), removedAt: null } };
}

/** Remove a staff member. They lose access at once; their records stay. */
export function removeStaff(member: StaffMember | undefined, now: Date): StaffResult<StaffMember> {
  if (!member) return fail("not_found", "That person isn't on your staff.");
  if (member.removedAt !== null) return fail("already_removed", "They were already removed.");
  return { ok: true, value: { ...member, removedAt: now.toISOString() } };
}
