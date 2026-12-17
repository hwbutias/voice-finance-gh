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
  /** Payments (masked), their history and the provider's updates. */
  "payments.view": ["operations", "finance", "support", "fraud_analyst", "compliance", "auditor"],
  /** Daily totals per provider, and payments where our record and the provider's disagree. */
  "reconciliation.view": ["finance", "operations", "auditor"],
  /** Look up one customer by phone number or customer ID (no list of everyone). */
  "customers.view": ["support", "operations", "fraud_analyst", "compliance", "auditor"],
  /** Agents' cash, float levels and reconciliation results. */
  "agents.view": ["operations", "finance", "compliance", "auditor"],
  /** Automatic-transfer rules: what ran, what was skipped and what failed. */
  "automation.view": ["operations", "technical", "support", "auditor"],
  /** Customers' problem reports and disputes, with staff notes. */
  "cases.view": ["support", "operations", "finance", "compliance", "auditor"],
  /** Take a case, add notes, move it along and resolve it (recording what the provider said; never moving money). */
  "cases.manage": ["support", "operations"],
  /** What the assistant understood, by language and kind of request (counts only, never the words). */
  "analytics.view": ["technical", "operations", "super_admin", "auditor"],
  /** Database, server and each provider's recent success rate. */
  "health.view": ["technical", "operations", "super_admin", "auditor"],
  /** The compliance register, customers' consents and mandates (counts), and period reports. */
  "compliance.view": ["compliance", "auditor", "super_admin"],
  /** Record progress on a register item (status, and where the evidence is). */
  "compliance.manage": ["compliance"],
  /** Which features are switched on, and the history of changes. */
  "flags.view": ["technical", "operations", "super_admin", "auditor"],
  /** Switch a feature on or off, with a reason. Live capabilities stay locked until their requirements are met. */
  "flags.manage": ["technical", "super_admin"],
  /** Service notices shown in customers' notifications. */
  "notices.view": ["operations", "support", "technical", "super_admin", "compliance", "auditor"],
  /** Write, publish (someone else's draft only) and withdraw service notices. */
  "notices.manage": ["operations", "super_admin"],
  /** Add staff, change a role, and disable or re-enable access (never their own). */
  "staff.manage": ["super_admin"],
} as const satisfies Record<string, readonly StaffRole[]>;
export type Permission = keyof typeof PERMISSIONS;

export const can = (role: StaffRole, permission: Permission): boolean => (PERMISSIONS[permission] as readonly StaffRole[]).includes(role);
export const permissionsOf = (role: StaffRole): Permission[] => (Object.keys(PERMISSIONS) as Permission[]).filter((p) => can(role, p));

export const REVIEW_OUTCOMES = ["no_action", "contacted_user", "pause_lifted", "escalated"] as const;
