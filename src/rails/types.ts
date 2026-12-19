/**
 * Shared types for the payment rails: the Ghana USSD catalog, the canonical intents the assistant
 * produces (always English JSON, whatever language the person spoke), and the routers' answers.
 *
 * Zero-knowledge rule for every rail: nothing here carries a PIN, OTP or security code, and no
 * function accepts one.
 */

// ---- Catalog --------------------------------------------------------------------------------

export type Carrier = "MTN" | "TELECEL" | "AT";
export type SimCarrier = Carrier | "ANY";
export type Rail = "MOMO" | "BANK" | "UTILITY" | "TELCO";

export type StepType =
  | "LABEL_SELECT"
  | "INPUT_PHONE"
  | "INPUT_ACCOUNT"
  | "INPUT_METER_ID"
  | "INPUT_AMOUNT"
  | "INPUT_REF"
  | "PIN_HANDOFF"
  | "SECURITY_CODE_HANDOFF"
  | "READ_RESULT";

export type UssdStep = {
  type: StepType;
  /** LABEL_SELECT only: case-insensitive patterns matched against the menu option's words, never its number. */
  labels?: string[];
  /** LABEL_SELECT only: the option's words as the provider shows them (what the Android engine matches). */
  text?: string;
  /** Pagination: the option that shows more choices ("More", "Next", "00"). */
  moreLabels?: string[];
};

/**
 * What a check against the provider's own pages found (19 Dec 2026 onwards).
 * official: the provider's own site; press: the provider quoted in the press; third_party: only
 * lists by others; not_found / conflict / suspended: the code is not offered for dialling.
 */
export type VerificationStatus = "official" | "press" | "third_party" | "not_found" | "conflict" | "suspended";
export type Verification = { status: VerificationStatus; checkedOn: string; sources: string[]; note?: string };

/** What a server API would have to do to cover the flow. */
export type ApiNeed = "collection" | "collection_then_disbursement" | "none";

export type UssdFlow = {
  flowId: string;
  intentTypes: IntentType[];
  rail: Rail;
  provider: string;
  /** null: no code in the catalog for this flow. */
  ussdCode: string | null;
  simCarrier: SimCarrier;
  /**
   * The menu path, when known. Empty: the path isn't known yet, so the Android engine only opens
   * the code and the person goes through the menu (it never guesses).
   */
  steps: UssdStep[];
  requiredConfirmations: number;
  timeoutSec: number;
  recoveryFlowId: string | null;
  apiNeed: ApiNeed;
  /** Hard-blocked: SensitiveFlowBlockedError, on every rail. */
  blocked?: { reason: string };
  /** Not offered at all for now (e.g. the provider's licence is in doubt). */
  suspended?: { reason: string };
  /** True until the code and menu wording are checked on a real line. */
  needsLiveVerify: boolean;
  verification: Verification;
  notes?: string;
  /** Format checks for INPUT_* steps (e.g. meter number lengths). */
  inputRules?: { field: "meterId" | "customerId" | "token"; pattern: string; description: string }[];
};

export type StandaloneCode = {
  code: string;
  carrier: Carrier;
  /** null: the purpose wasn't given and isn't known; shown as "purpose not confirmed". */
  purpose: string | null;
  blocked?: { reason: string };
  needsLiveVerify: boolean;
  verification: Verification;
};

export type UssdCatalog = {
  version: string;
  source: string;
  flows: UssdFlow[];
  standaloneCodes: StandaloneCode[];
};

export type BankEntry = {
  bankCode: string;
  name: string;
  ussdCode: string | null;
  /** Developer portal named in the owner's brief (not visited or verified). */
  sandboxPortal?: string;
  /** Known names for a hand-off to the bank's own app. Empty: none verified, so the person opens it. */
  androidPackages: string[];
  iosUrlSchemes: string[];
  supports: BankDirection[];
  needsLiveVerify: boolean;
  verification: Verification;
  notes?: string;
};

export type BanksCatalog = {
  version: string;
  source: string;
  banks: BankEntry[];
};

// ---- Canonical intents ----------------------------------------------------------------------

export const INTENT_TYPES = [
  "SEND_MOMO",
  "SEND_OTHER_NETWORK",
  "SEND_BANK",
  "PAY_MERCHANT",
  "PAY_BILL_ECG",
  "PAY_BILL_GWL",
  "PAY_BILL_OTHER",
  "BUY_AIRTIME",
  "BUY_DATA",
  "CHECK_BALANCE",
  "MY_APPROVALS",
  "ALLOW_CASH_OUT",
  "ATM_TOKEN",
  "AUDIT_VAS",
  "SIM_CHECK",
] as const;
export type IntentType = (typeof INTENT_TYPES)[number];

/** Where the network came from. Ghana has number portability, so a prefix is only ever a hint. */
export type NetworkSource = "user" | "name_enquiry" | "prefix_hint";

/** The one shape every rail executes. Always English, whatever the person said. */
export type PaymentIntent = {
  type: IntentType;
  /** Which wallet pays (the person's SIM/wallet). */
  sourceCarrier: Carrier | null;
  recipient: {
    /** The words the person used ("Ama"), for display only. */
    query: string | null;
    /** 10-digit national number, "0244001250". */
    phone: string | null;
    name: string | null;
    bankCode: string | null;
    accountNumber: string | null;
    meterId: string | null;
    customerId: string | null;
  };
  /** The recipient's network, when the person or a name check said so; never set from a prefix alone. */
  networkOverride: Carrier | null;
  networkSource: NetworkSource | null;
  amountGhs: number | null;
  reference: string | null;
  /** ALLOW_CASH_OUT: the person confirmed twice that someone may cash out from their wallet. */
  extraConfirmation: boolean;
  /** The language the person used ("en", "tw"); the intent itself stays English. */
  spokenLanguage: "en" | "tw";
};

/** "Make it 2 cedis": one field changes, the rest stay. */
export type SlotEdit =
  | { field: "amountGhs"; value: number }
  | { field: "reference"; value: string | null }
  | { field: "recipient.phone"; value: string }
  | { field: "recipient.name"; value: string | null }
  | { field: "networkOverride"; value: Carrier }
  | { field: "sourceCarrier"; value: Carrier };

// ---- Routing --------------------------------------------------------------------------------

export type Platform = "ios" | "android" | "web";

export type ApiCapabilities = {
  /** The server can prompt the person's wallet to pay (collection). */
  collections: boolean;
  /** The server can pay out from its own pre-funded balance (disbursement). */
  disbursements: boolean;
  /** Flows the connected partner actually covers (e.g. a biller it lists). */
  flowIds: string[];
};

export type RouteInput = {
  platform: Platform;
  isOnline: boolean;
  flowId: string;
  apiCapabilities: ApiCapabilities;
  /** Android: the person switched on the app's accessibility service. */
  androidUssdEngineOn?: boolean;
};

export type ExecutionRail = "API_PUSH" | "ANDROID_USSD" | "GUIDED_HANDOFF" | "UNAVAILABLE";

export type RouteDecision = {
  rail: ExecutionRail;
  flowId: string;
  /** ANDROID_USSD: drive the menu to the PIN, or only open it (path unknown / engine off). */
  mode?: "drive_to_pin" | "open_only";
  /** Percent-encoded tel: link ("tel:*170%23"), for rails that open the phone's USSD. */
  telUrl?: string;
  needsLiveVerify: boolean;
  /** How the code was checked against the provider's own pages. */
  verification: VerificationStatus;
  reason: string;
};

// ---- Banks ----------------------------------------------------------------------------------

export type BankDirection = "BANK_TO_MOMO" | "MOMO_TO_BANK" | "BANK_TO_BANK_GIP" | "BALANCE" | "APPROVE_BANK_TO_WALLET";

/** Canonical English bank intent. */
export type BankPaymentIntent = {
  direction: BankDirection;
  bankCode: string;
  /** Destination for payouts; the person's own account for BALANCE. Never a PIN or OTP. */
  accountNumber: string | null;
  /** Mobile money side (BANK_TO_MOMO destination or MOMO_TO_BANK source), 10-digit national. */
  walletPhone: string | null;
  walletCarrier: Carrier | null;
  amountGhs: number | null;
  reference: string | null;
  spokenLanguage: "en" | "tw";
};

export type BankRail = "BANK_USSD_RAIL" | "BANK_APP_ASSIST_RAIL" | "LICENSED_API_GIP_RAIL" | "OPEN_BANKING_FUTURE_ADAPTER" | "UNAVAILABLE";

export type BankApiCapabilities = {
  /** Collect from the person's wallet by prompt (they approve with their own PIN on the network's screen). */
  momoCollection: boolean;
  /** Pay out to bank accounts over GIP from our pre-funded balance. */
  gipPayout: boolean;
  /** Resolve an account's registered name before confirmation. Required for any payout. */
  accountNameEnquiry: boolean;
  /** Payout limits the partner states, in GHS. */
  minGhs: number;
  maxGhs: number;
};

export type OpenBankingScope = "accounts:read" | "balances:read" | "payments:initiate";

export type OpenBankingConsent = {
  consentId: string;
  bankCode: string;
  scopes: OpenBankingScope[];
  grantedAtIso: string;
  expiresAtIso: string;
  revokedAtIso: string | null;
  audit: { atIso: string; event: "granted" | "used" | "refreshed" | "revoked"; detail: string }[];
};

export type BankRouteInput = {
  platform: Platform;
  isOnline: boolean;
  intent: BankPaymentIntent;
  api: BankApiCapabilities | null;
  /** The person asked to use their bank's app (e.g. a high amount). */
  prefersApp?: boolean;
  /** Only once an Open Banking adapter is certified and switched on. */
  openBanking?: { enabled: boolean; consents: OpenBankingConsent[]; nowIso: string };
  androidUssdEngineOn?: boolean;
};

export type BankRouteDecision = {
  rail: BankRail;
  bankCode: string;
  direction: BankDirection;
  mode?: "open_only";
  telUrl?: string;
  /** BANK_APP_ASSIST_RAIL: what to copy, in order, and where to go. Never a PIN or OTP. */
  appAssist?: { copySteps: { label: string; value: string }[]; androidPackages: string[]; iosUrlSchemes: string[] };
  needsLiveVerify: boolean;
  verification: VerificationStatus | null;
  reason: string;
};

// ---- Reconciliation and disputes ------------------------------------------------------------

export type BankTxnStatus = "SUBMITTED" | "SUCCESS" | "FAILED" | "PENDING_GIP_RECONCILE";

export type BankTxn = {
  txnRef: string;
  sourceRail: BankRail | ExecutionRail;
  destRail: "MOMO" | "BANK";
  bankCode: string;
  accountNumber: string | null;
  amountGhs: number;
  submittedAtIso: string;
  status: BankTxnStatus;
  /** When the reconcile window closes (PENDING_GIP_RECONCILE). */
  reconcileAfterIso?: string;
};

export type ErrorClass = "TIMEOUT" | "PENDING_DEBIT" | "DEBITED_NOT_CREDITED" | "PROVIDER_FAILED" | "UNKNOWN";

/** For a failed or stuck bank/MoMo transfer. Masked and redacted: safe to send to a bank or partner. */
export type BankDisputeDossier = {
  txnRef: string;
  sourceRail: string;
  destRail: string;
  bankCode: string;
  maskedAccountLast4: string | null;
  amountGhs: number;
  timestampIso: string;
  errorClass: ErrorClass;
  /** The catalog holds no verified toll-free numbers yet: the bank to look up, and where. */
  bankTollFreeLookup: { bankCode: string; bankName: string; phone: string | null; note: string };
  ussdResponseSnippetRedacted: string | null;
  status: BankTxnStatus;
  reconcileAfterIso: string | null;
};

// ---- Automation -----------------------------------------------------------------------------

/** "When my balance is below X, remind me to send Y": a reminder with a pre-filled card, never a silent payment. */
export type PendingRuleIntent = {
  ruleId: string;
  when: { balanceOf: { kind: "wallet"; carrier: Carrier } | { kind: "bank"; bankCode: string }; belowGhs: number };
  then: { intent: PaymentIntent | BankPaymentIntent; notify: ("push" | "voice")[] };
  /** At most one reminder per this many hours. */
  cooldownHours: number;
  lastFiredIso: string | null;
};

export type RuleDraft = {
  ruleId: string;
  /** Opens the confirmation card; the person still confirms and approves with their own PIN. */
  action: "OPEN_CONFIRMATION_CARD";
  intent: PaymentIntent | BankPaymentIntent;
  notify: ("push" | "voice")[];
  message: string;
};
