/**
 * ADMIN-001 part 3b: fixed lists staff work with. Staff can switch only the
 * features listed here, and record progress only on the register items listed
 * here; they can't invent new ones from the portal.
 */

export type FeatureFlag = {
  label: string;
  description: string;
  /** On or off before anyone has changed it. */
  defaultOn: boolean;
  /** Set when the feature can't be switched on yet, with the reason. */
  locked?: string;
};

/**
 * PRD §26/§42: the simulated experience is complete; live capabilities are
 * switched on progressively, once their release requirements are met.
 */
export const FEATURE_FLAGS = {
  assistant: {
    label: "Voice and text assistant",
    description: "Customers can ask the assistant to prepare payments. Off: the app says the assistant isn't available and customers use the buttons.",
    defaultOn: true,
  },
  new_automation_rules: {
    label: "New automatic-transfer rules",
    description: "Customers can create new rules. Off: existing rules keep their state; no new rules can be made.",
    defaultOn: true,
  },
  bill_payments: {
    label: "Bills, airtime and data",
    description: "Customers can prepare bill, airtime and data payments. Off: nothing new can be prepared; payments already sent continue.",
    defaultOn: true,
  },
  live_provider_connections: {
    label: "Live provider connections",
    description: "Real banks, wallets and billers instead of the simulated ones.",
    defaultOn: false,
    locked: "Needs signed provider agreements, sandbox tests and the PRD's release gates. No provider partner is chosen yet.",
  },
  sms_and_push: {
    label: "SMS and push messages",
    description: "Send notifications by SMS and push as well as in the app.",
    defaultOn: false,
    locked: "No SMS or push provider is chosen yet.",
  },
} as const satisfies Record<string, FeatureFlag>;
export type FeatureFlagKey = keyof typeof FEATURE_FLAGS;
export const FEATURE_FLAG_KEYS = Object.keys(FEATURE_FLAGS) as FeatureFlagKey[];

/**
 * PRD §33/§36: what has to be assessed. The register records the compliance
 * team's progress and where the evidence is kept; it does not decide anything.
 */
export const COMPLIANCE_ITEMS = {
  act_987: "Payment Systems and Services Act, 2019 (Act 987)",
  act_843: "Data Protection Act, 2012 (Act 843)",
  licensing: "Bank of Ghana licence or licensed partner model",
  kyc: "Customer verification (KYC)",
  aml_cft: "Anti-money laundering and counter-terrorist financing (AML/CFT)",
  consumer_protection: "Consumer protection and fee disclosure",
  disputes: "Complaints and dispute handling",
  reporting: "Regulatory reporting",
  cybersecurity: "Cybersecurity requirements",
  agent_authorisation: "Agent authorisation",
  debit_mandates: "Valid debit mandates for automatic transfers",
  data_retention: "Data retention periods",
} as const;
export type ComplianceItemKey = keyof typeof COMPLIANCE_ITEMS;
export const COMPLIANCE_ITEM_KEYS = Object.keys(COMPLIANCE_ITEMS) as ComplianceItemKey[];
export const COMPLIANCE_STATUSES = ["not_started", "in_progress", "waiting_on_advice", "documented"] as const;
export type ComplianceStatus = (typeof COMPLIANCE_STATUSES)[number];

/**
 * Why a service notice can't be published: scammers copy official messages,
 * so a notice never carries a link or a phone number to call. (Telling
 * customers "we will never ask for your PIN" is fine.)
 */
export function noticeProblem(text: string): "has_link" | "has_phone_number" | null {
  if (/https?:|www\.|\b[a-z0-9-]+\.(com|gh|org|net|io|link|me|app)\b/i.test(text)) return "has_link";
  const digits = text.replace(/[\s()-]/g, "");
  if (/(?<!\d)(\+?233|0)\d{9}(?!\d)/.test(digits) || /\*\d{2,4}[#*]/.test(text)) return "has_phone_number";
  return null;
}
