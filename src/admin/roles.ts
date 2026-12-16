/**
 * ADMIN-001: staff roles and what each may do (least privilege, PRD §25 and §28).
 *
 * Shared by the server (which enforces it) and the admin page (which only
 * hides what a role can't use). No role can move customer money, see or reset
 * PINs, passwords or provider credentials, or sign in as a customer: there are
 * no such permissions, and no admin endpoint does any of it.
 */

export const STAFF_ROLES = ["super_admin", "operations", "compliance", "fraud_analyst", "support", "finance", "technical", "auditor"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export const PERMISSIONS = {
  /** Totals only: no names, numbers or single payments. */
  "overview.view": STAFF_ROLES,
  /** Flagged scam reports, automatic pauses and high-risk payments (masked customer details). */
  "reviews.view": ["fraud_analyst", "compliance", "auditor"],
  /** Record a decision on a flag (once; it can't be changed afterwards). */
  "reviews.decide": ["fraud_analyst"],
  /** The staff audit trail. */
  "audit.view": ["auditor", "compliance", "super_admin"],
  /** Who has staff access, and in which role. */
  "staff.view": ["super_admin", "auditor"],
} as const satisfies Record<string, readonly StaffRole[]>;
export type Permission = keyof typeof PERMISSIONS;

export const can = (role: StaffRole, permission: Permission): boolean => (PERMISSIONS[permission] as readonly StaffRole[]).includes(role);
export const permissionsOf = (role: StaffRole): Permission[] => (Object.keys(PERMISSIONS) as Permission[]).filter((p) => can(role, p));

export const REVIEW_OUTCOMES = ["no_action", "contacted_user", "pause_lifted", "escalated"] as const;
