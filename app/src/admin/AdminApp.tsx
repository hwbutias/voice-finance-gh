import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Activity, Bot, ClipboardList, Headset, Languages, Gauge, Landmark, LogOut, ReceiptText, ScrollText, ShieldAlert, Store, UserSearch, Users } from "lucide-react";
import type { Permission, StaffRole } from "../../../src/admin/roles.js";
import { formatCedis, pesewas } from "../../../src/money.js";
import { AdminApi } from "./api";
import { Analytics, Cases, HealthPage } from "./Support";
import { Agents, AutomationMonitor, Customers, Payments, Reconciliation } from "./Monitoring";
import { btn, card, primary, Problem, useLoad, when } from "./ui";

type Me = { id: string; name: string; email: string; role: StaffRole; permissions: Permission[] };
type Page = "overview" | "cases" | "analytics" | "health" | "payments" | "reconciliation" | "customers" | "agents" | "automation" | "reviews" | "audit" | "staff";

export const ROLE_LABEL: Record<StaffRole, string> = {
  super_admin: "Super administrator",
  operations: "Operations administrator",
  compliance: "Compliance officer",
  fraud_analyst: "Fraud analyst",
  support: "Support officer",
  finance: "Finance officer",
  technical: "Technical administrator",
  auditor: "Auditor (read-only)",
};

const DEMO_EMAILS: Array<[string, StaffRole]> = [
  ["fraud.analyst@staff.demo", "fraud_analyst"],
  ["auditor@staff.demo", "auditor"],
  ["compliance@staff.demo", "compliance"],
  ["super.admin@staff.demo", "super_admin"],
  ["support@staff.demo", "support"],
  ["operations@staff.demo", "operations"],
  ["finance@staff.demo", "finance"],
  ["technical@staff.demo", "technical"],
];



/** ADMIN-001: the staff portal (separate from the customer app). */
export function AdminApp({ api: given }: { api?: AdminApi } = {}) {
  const api = useMemo(() => given ?? new AdminApi(), [given]);
  const [me, setMe] = useState<Me | null>(null);
  const [checking, setChecking] = useState(true);
  const [page, setPage] = useState<Page>("overview");

  useEffect(() => {
    if (!api.token) return setChecking(false);
    void api.call<{ staff: Me }>("GET", "/admin/me").then((r) => {
      if (r.ok) setMe(r.body.staff);
      setChecking(false);
    });
  }, [api]);

  const signOut = async () => {
    await api.call("POST", "/admin/auth/sign-out");
    api.token = null;
    setMe(null);
    setPage("overview");
  };

  const nav: Array<{ page: Page; label: string; Icon: typeof Gauge; permission: Permission }> = [
    { page: "overview", label: "Overview", Icon: Gauge, permission: "overview.view" },
    { page: "cases", label: "Support and disputes", Icon: Headset, permission: "cases.view" },
    { page: "payments", label: "Payments", Icon: ReceiptText, permission: "payments.view" },
    { page: "reconciliation", label: "Reconciliation", Icon: Landmark, permission: "reconciliation.view" },
    { page: "customers", label: "Customers", Icon: UserSearch, permission: "customers.view" },
    { page: "agents", label: "Agents", Icon: Store, permission: "agents.view" },
    { page: "automation", label: "Automation", Icon: Bot, permission: "automation.view" },
    { page: "reviews", label: "Fraud reviews", Icon: ShieldAlert, permission: "reviews.view" },
    { page: "analytics", label: "Language and AI", Icon: Languages, permission: "analytics.view" },
    { page: "health", label: "System health", Icon: Activity, permission: "health.view" },
    { page: "audit", label: "Audit log", Icon: ScrollText, permission: "audit.view" },
    { page: "staff", label: "Staff access", Icon: Users, permission: "staff.view" },
  ];

  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <div className="bg-[#171C46] px-6 py-2 text-xs text-white">
        Admin portal · Prototype with fictional data only · Not for production (no identity provider chosen yet)
      </div>
      {checking ? null : !me ? (
        <SignIn api={api} onSignedIn={setMe} />
      ) : (
        <div className="mx-auto flex max-w-6xl gap-6 px-6 py-6">
          <aside className="w-56 shrink-0">
            <p className="text-sm font-semibold">{me.name}</p>
            <p className="text-xs text-muted">{ROLE_LABEL[me.role]}</p>
            <nav aria-label="Admin sections" className="mt-5 space-y-1">
              {nav
                .filter((n) => me.permissions.includes(n.permission))
                .map(({ page: p, label, Icon }) => (
                  <button
                    key={p}
                    type="button"
                    aria-current={page === p ? "page" : undefined}
                    onClick={() => setPage(p)}
                    className={`flex min-h-11 w-full items-center gap-2 rounded-xl px-3 text-left text-sm ${page === p ? "bg-surface font-semibold shadow-sm" : "text-muted hover:bg-surface"}`}
                  >
                    <Icon size={18} aria-hidden /> {label}
                  </button>
                ))}
            </nav>
            <button type="button" onClick={() => void signOut()} className="mt-6 flex min-h-11 items-center gap-2 px-3 text-sm text-muted hover:text-ink">
              <LogOut size={18} aria-hidden /> Sign out
            </button>
          </aside>
          <main className="min-w-0 flex-1">
            {page === "overview" && <Overview api={api} me={me} />}
            {page === "cases" && me.permissions.includes("cases.view") && <Cases api={api} canManage={me.permissions.includes("cases.manage")} myId={me.id} />}
            {page === "analytics" && me.permissions.includes("analytics.view") && <Analytics api={api} />}
            {page === "health" && me.permissions.includes("health.view") && <HealthPage api={api} />}
            {page === "payments" && me.permissions.includes("payments.view") && <Payments api={api} />}
            {page === "reconciliation" && me.permissions.includes("reconciliation.view") && <Reconciliation api={api} />}
            {page === "customers" && me.permissions.includes("customers.view") && <Customers api={api} />}
            {page === "agents" && me.permissions.includes("agents.view") && <Agents api={api} />}
            {page === "automation" && me.permissions.includes("automation.view") && <AutomationMonitor api={api} />}
            {page === "reviews" && me.permissions.includes("reviews.view") && <Reviews api={api} me={me} />}
            {page === "audit" && me.permissions.includes("audit.view") && <Audit api={api} />}
            {page === "staff" && me.permissions.includes("staff.view") && <StaffList api={api} />}
          </main>
        </div>
      )}
    </div>
  );
}

function SignIn({ api, onSignedIn }: { api: AdminApi; onSignedIn: (me: Me) => void }) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [demoCode, setDemoCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const start = async (address = email) => {
    setEmail(address);
    const r = await api.call<{ sent: boolean; demo_code?: string }>("POST", "/admin/auth/start", { email: address });
    if (!r.ok) return setError(r.message);
    setError(null);
    setSent(true);
    setDemoCode(r.body.demo_code ?? null);
    setCode("");
  };
  const verify = async () => {
    const r = await api.call<{ token: string; staff: Me }>("POST", "/admin/auth/verify", { email, code });
    if (!r.ok) return setError(r.message);
    api.token = r.body.token;
    onSignedIn(r.body.staff);
  };

  return (
    <main className="mx-auto max-w-md px-6 py-12">
      <h1 className="text-xl font-semibold">Staff sign-in</h1>
      <p className="mt-2 text-sm text-muted">
        For authorised staff only. Staff accounts are separate from customer accounts. Everything you open or decide here is recorded in the audit log.
      </p>
      {error && (
        <p role="alert" className="mt-4 rounded-xl border border-error/30 bg-error/5 p-3 text-sm text-error">
          {error}
        </p>
      )}
      {!sent ? (
        <form
          className="mt-6 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void start();
          }}
        >
          <label htmlFor="staff-email" className="text-sm font-medium">
            Work email
          </label>
          <input id="staff-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="min-h-12 w-full rounded-xl border border-line bg-surface px-3" autoComplete="username" />
          <button type="submit" className={`${primary} w-full`}>
            Send sign-in code
          </button>
          <div className="rounded-xl border border-dashed border-line p-3 text-xs text-muted">
            <p>Demo staff (fictional), one per role:</p>
            <ul className="mt-2 flex flex-wrap gap-2">
              {DEMO_EMAILS.map(([address, role]) => (
                <li key={address}>
                  <button type="button" className="rounded-full border border-line px-3 py-1 text-ink hover:border-accent" onClick={() => void start(address)}>
                    {ROLE_LABEL[role]}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </form>
      ) : (
        <form
          className="mt-6 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void verify();
          }}
        >
          <p className="text-sm">If {email} is a staff account, a code is on its way.</p>
          {demoCode && (
            <p className="rounded-xl border border-dashed border-line p-3 text-sm">
              <span className="font-semibold">DEMO code:</span> <span className="font-mono">{demoCode}</span> (no email or SMS service is chosen yet)
            </p>
          )}
          <label htmlFor="staff-code" className="text-sm font-medium">
            Six-digit code
          </label>
          <input id="staff-code" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} className="min-h-12 w-full rounded-xl border border-line bg-surface px-3 font-mono tracking-widest" autoComplete="one-time-code" />
          <button type="submit" className={`${primary} w-full`} disabled={code.length !== 6}>
            Sign in
          </button>
          <button type="button" className={`${btn} w-full`} onClick={() => setSent(false)}>
            Use another email
          </button>
        </form>
      )}
    </main>
  );
}



type OverviewData = {
  customers: number;
  paymentsToday: Record<string, number>;
  openReviews: { fraud_report: number; automatic_pause: number; high_risk_payment: number };
  pausedNow: number;
  scamReportsLast7Days: number;
  highRiskWarningsLast7Days: number;
  openSupportCases: number;
};

function Overview({ api, me }: { api: AdminApi; me: Me }) {
  const load = useCallback(() => api.call<{ overview: OverviewData }>("GET", "/admin/overview"), [api]);
  const { data, error } = useLoad(load);
  const o = data?.overview;
  const paymentsToday = o ? Object.values(o.paymentsToday).reduce((a, b) => a + b, 0) : 0;
  const Tile = ({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) => (
    <div className={card}>
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-1 text-3xl font-semibold tabular-nums">{value}</p>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
  return (
    <section aria-labelledby="overview-title">
      <h1 id="overview-title" className="text-xl font-semibold">
        Overview
      </h1>
      <p className="mt-1 text-sm text-muted">Totals only. No names, numbers or single payments are shown here.</p>
      <Problem text={error} />
      {o && (
        <>
          <div className="mt-4 grid grid-cols-3 gap-4">
            <Tile label="Customers" value={o.customers} />
            <Tile label="Payments today" value={paymentsToday} hint={Object.entries(o.paymentsToday).map(([s, n]) => `${s.replace(/_/g, " ")}: ${n}`).join(" · ") || "None yet"} />
            <Tile label="Sending paused now" value={o.pausedNow} hint="Customers with a pause in force" />
            <Tile label="Open fraud reviews" value={o.openReviews.fraud_report + o.openReviews.automatic_pause + o.openReviews.high_risk_payment} hint={`${o.openReviews.fraud_report} scam reports · ${o.openReviews.automatic_pause} automatic pauses · ${o.openReviews.high_risk_payment} high-risk payments`} />
            <Tile label="Scam reports, last 7 days" value={o.scamReportsLast7Days} />
            <Tile label="High-risk warnings, last 7 days" value={o.highRiskWarningsLast7Days} />
            <Tile label="Open support cases" value={o.openSupportCases} hint="Problem reports and disputes not yet resolved" />
          </div>
        </>
      )}
      <div className={`${card} mt-6`}>
        <h2 className="text-sm font-semibold">What staff can't do here</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted">
          <li>Move or refund customer money, or change a payment.</li>
          <li>See or reset PINs, passwords or provider sign-ins. Customers approve payments on their provider's own prompt.</li>
          <li>Sign in as a customer.</li>
        </ul>
        <p className="mt-3 text-xs text-muted">
          You are signed in as {ROLE_LABEL[me.role]}. Your role allows: {me.permissions.join(", ")}.
        </p>
      </div>
    </section>
  );
}

type Review = {
  id: string;
  kind: "fraud_report" | "automatic_pause" | "high_risk_payment";
  createdAt: string;
  reviewedAt: string | null;
  outcome: string | null;
  customer: { id: string; name: string; phoneMasked: string | null; language: string };
  summary: Record<string, unknown>;
};
type ReviewDetail = Review & {
  context: { fraudReports: number; automaticPauses: number; highRiskPayments: number; pausedNow: boolean; signInsLast7Days: number; wrongCodesLast7Days: number };
  history: Array<{ id: string; kind: Review["kind"]; createdAt: string; outcome: string | null }>;
};

const KIND_LABEL: Record<Review["kind"], string> = { fraud_report: "Scam report", automatic_pause: "Automatic pause", high_risk_payment: "High-risk payment" };
const OUTCOME_LABEL: Record<string, string> = { no_action: "No action needed", contacted_user: "Contacted the customer", pause_lifted: "Lifted the pause", escalated: "Escalated" };
const REASON_LABEL: Record<string, string> = {
  pressured: "Pressured to pay",
  unknown_person: "Paid someone they don't know",
  account_misuse: "Someone else may be using the account",
  scam_warning: "Reported from a scam warning",
  other: "Other",
  repeated_declines: "Several declined approvals in a row",
};

function summaryLine(r: Review): string {
  const s = r.summary;
  const parts: string[] = [];
  if (typeof s.reason === "string") parts.push(REASON_LABEL[s.reason] ?? s.reason);
  if (typeof s.amount === "number") parts.push(formatCedis(pesewas(s.amount)));
  if (typeof s.recipient === "string") parts.push(`to ${s.recipient}`);
  if (Array.isArray(s.signals) && s.signals.length) parts.push(`signals: ${s.signals.join(", ")}`);
  return parts.join(" · ") || "—";
}

function Reviews({ api, me }: { api: AdminApi; me: Me }) {
  const [status, setStatus] = useState<"open" | "reviewed">("open");
  const [selected, setSelected] = useState<string | null>(null);
  const load = useCallback(() => api.call<{ items: Review[] }>("GET", `/admin/reviews?status=${status}`), [api, status]);
  const { data, error, reload } = useLoad(load);
  return (
    <section aria-labelledby="reviews-title">
      <h1 id="reviews-title" className="text-xl font-semibold">
        Fraud reviews
      </h1>
      <p className="mt-1 text-sm text-muted">Scam reports, automatic pauses and high-risk payments customers went ahead with. Customer numbers are masked.</p>
      <div role="tablist" className="mt-4 flex gap-2">
        {(["open", "reviewed"] as const).map((s) => (
          <button
            key={s}
            type="button"
            role="tab"
            aria-selected={status === s}
            onClick={() => {
              setStatus(s);
              setSelected(null);
            }}
            className={status === s ? primary : btn}
          >
            {s === "open" ? "Waiting for review" : "Decided"}
          </button>
        ))}
      </div>
      <Problem text={error} />
      <div className="mt-4 grid grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] gap-4">
        <ul className="space-y-2" aria-label="Flags">
          {data?.items.length === 0 && <li className="text-sm text-muted">{status === "open" ? "Nothing waiting. 🎉" : "No decisions yet."}</li>}
          {data?.items.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                onClick={() => setSelected(r.id)}
                aria-current={selected === r.id ? "true" : undefined}
                className={`w-full rounded-2xl border bg-surface p-4 text-left text-sm hover:border-accent ${selected === r.id ? "border-accent" : "border-line"}`}
              >
                <span className="flex justify-between gap-2">
                  <span className="font-semibold">{KIND_LABEL[r.kind]}</span>
                  <span className="text-xs text-muted">{when(r.createdAt)}</span>
                </span>
                <span className="mt-1 block">
                  {r.customer.name} · {r.customer.phoneMasked ?? "no number"}
                </span>
                <span className="mt-1 block text-muted">{summaryLine(r)}</span>
                {r.outcome && <span className="mt-1 block text-xs">Decision: {OUTCOME_LABEL[r.outcome]}</span>}
              </button>
            </li>
          ))}
        </ul>
        {selected ? (
          <ReviewPanel key={selected} api={api} id={selected} canDecide={me.permissions.includes("reviews.decide")} onDecided={() => void reload()} />
        ) : (
          <p className="text-sm text-muted">Choose a flag to see it. Opening it is recorded in the audit log.</p>
        )}
      </div>
    </section>
  );
}

function ReviewPanel({ api, id, canDecide, onDecided }: { api: AdminApi; id: string; canDecide: boolean; onDecided: () => void }) {
  const load = useCallback(() => api.call<{ review: ReviewDetail }>("GET", `/admin/reviews/${id}`), [api, id]);
  const { data, error, reload } = useLoad(load);
  const [outcome, setOutcome] = useState<string>("");
  const [note, setNote] = useState("");
  const [sendError, setSendError] = useState<string | null>(null);
  const r = data?.review;
  if (!r) return <Problem text={error} />;
  const outcomes = ["no_action", "contacted_user", ...(r.kind === "automatic_pause" ? ["pause_lifted"] : []), "escalated"];
  const decide = async () => {
    const res = await api.call("POST", `/admin/reviews/${id}/decision`, { outcome, note });
    if (!res.ok) return setSendError(res.message);
    setSendError(null);
    await reload();
    onDecided();
  };
  const row = "flex justify-between gap-3 py-1.5 text-sm";
  const s = r.summary;
  return (
    <article aria-labelledby="review-title" className={card}>
      <h2 id="review-title" className="text-base font-semibold">
        {KIND_LABEL[r.kind]}
      </h2>
      <dl className="mt-3 divide-y divide-line">
        <div className={row}>
          <dt className="text-muted">Customer</dt>
          <dd className="text-right">
            {r.customer.name} · {r.customer.phoneMasked ?? "—"} · {r.customer.language === "tw" ? "Twi" : "English"}
          </dd>
        </div>
        <div className={row}>
          <dt className="text-muted">Flagged</dt>
          <dd>{when(r.createdAt)}</dd>
        </div>
        {typeof s.reason === "string" && (
          <div className={row}>
            <dt className="text-muted">Reason</dt>
            <dd className="text-right">{REASON_LABEL[s.reason] ?? s.reason}</dd>
          </div>
        )}
        {typeof s.channel === "string" && (
          <div className={row}>
            <dt className="text-muted">Reported from</dt>
            <dd>{s.channel === "payment" ? "a payment warning" : "the Safety screen"}</dd>
          </div>
        )}
        {typeof s.amount === "number" && (
          <div className={row}>
            <dt className="text-muted">Payment</dt>
            <dd className="text-right">
              {formatCedis(pesewas(s.amount))} to {String(s.recipient)} · {String(s.status).replace(/_/g, " ")}
            </dd>
          </div>
        )}
        {Array.isArray(s.signals) && (
          <div className={row}>
            <dt className="text-muted">Warning signals</dt>
            <dd className="text-right">
              {s.signals.join(", ") || "none"}
              {s.acknowledged === true ? " · customer ticked the warning" : ""}
            </dd>
          </div>
        )}
        {typeof s.startedAt === "string" && (
          <div className={row}>
            <dt className="text-muted">Pause</dt>
            <dd className="text-right">
              from {when(s.startedAt)} until {when(s.endsAt as string | null)}
              {s.liftedAt ? ` · lifted ${when(s.liftedAt as string)} (${String(s.liftedBy)})` : ""}
            </dd>
          </div>
        )}
      </dl>
      <h3 className="mt-4 text-sm font-semibold">This customer's safety picture</h3>
      <ul className="mt-1 grid grid-cols-2 gap-x-4 text-sm text-muted">
        <li>Scam reports: {r.context.fraudReports}</li>
        <li>Automatic pauses: {r.context.automaticPauses}</li>
        <li>High-risk payments: {r.context.highRiskPayments}</li>
        <li>Paused now: {r.context.pausedNow ? "yes" : "no"}</li>
        <li>Sign-ins, 7 days: {r.context.signInsLast7Days}</li>
        <li>Wrong codes, 7 days: {r.context.wrongCodesLast7Days}</li>
      </ul>
      {r.history.length > 0 && (
        <>
          <h3 className="mt-4 text-sm font-semibold">Earlier flags</h3>
          <ul className="mt-1 text-sm text-muted">
            {r.history.map((h) => (
              <li key={h.id}>
                {when(h.createdAt)} · {KIND_LABEL[h.kind]} · {h.outcome ? OUTCOME_LABEL[h.outcome] : "waiting"}
              </li>
            ))}
          </ul>
        </>
      )}
      {r.outcome ? (
        <p role="status" className="mt-4 flex items-center gap-2 rounded-xl bg-canvas p-3 text-sm">
          <ClipboardList size={18} aria-hidden /> Decided {when(r.reviewedAt)}: {OUTCOME_LABEL[r.outcome]}. Decisions can't be changed; the note is in the audit log.
        </p>
      ) : canDecide ? (
        <form
          className="mt-4 space-y-3 border-t border-line pt-4"
          onSubmit={(e) => {
            e.preventDefault();
            void decide();
          }}
        >
          <fieldset>
            <legend className="text-sm font-semibold">Decision</legend>
            <div className="mt-2 space-y-1">
              {outcomes.map((o) => (
                <label key={o} className="flex min-h-10 items-center gap-2 text-sm">
                  <input type="radio" name="outcome" value={o} checked={outcome === o} onChange={() => setOutcome(o)} /> {OUTCOME_LABEL[o]}
                </label>
              ))}
            </div>
          </fieldset>
          <label htmlFor="review-note" className="text-sm font-medium">
            Reason (kept in the audit log)
          </label>
          <textarea id="review-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={3} className="w-full rounded-xl border border-line bg-canvas p-3 text-sm" />
          <Problem text={sendError} />
          <button type="submit" className={primary} disabled={!outcome || note.trim().length < 5}>
            Record decision
          </button>
          <p className="text-xs text-muted">A decision is recorded once and can't be changed. Lifting a pause lets the customer send money again.</p>
        </form>
      ) : (
        <p className="mt-4 text-sm text-muted">Your role can read reviews but not decide them.</p>
      )}
    </article>
  );
}

type AuditEntry = { id: number; staffName: string | null; action: string; outcome: string; subjectId: string | null; userId: string | null; detail: Record<string, unknown>; at: string };

function Audit({ api }: { api: AdminApi }) {
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(true);
  const load = useCallback(
    async (before?: number) => {
      const r = await api.call<{ entries: AuditEntry[] }>("GET", `/admin/audit${before ? `?before=${before}` : ""}`);
      if (!r.ok) return setError(r.message);
      setError(null);
      setMore(r.body.entries.length === 100);
      setEntries((old) => (before ? [...old, ...r.body.entries] : r.body.entries));
    },
    [api],
  );
  useEffect(() => void load(), [load]);
  return (
    <section aria-labelledby="audit-title">
      <h1 id="audit-title" className="text-xl font-semibold">
        Audit log
      </h1>
      <p className="mt-1 text-sm text-muted">Everything staff open or decide, refusals and failed sign-ins. Entries can't be changed or deleted. Reading this log is recorded too.</p>
      <Problem text={error} />
      <div className="mt-4 overflow-x-auto rounded-2xl border border-line bg-surface">
        <table className="w-full text-left text-sm">
          <thead className="text-xs text-muted">
            <tr>
              <th className="p-3 font-medium">When</th>
              <th className="p-3 font-medium">Staff</th>
              <th className="p-3 font-medium">Action</th>
              <th className="p-3 font-medium">Result</th>
              <th className="p-3 font-medium">Customer</th>
              <th className="p-3 font-medium">Details</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {entries.map((e) => (
              <tr key={e.id}>
                <td className="p-3 whitespace-nowrap">{when(e.at)}</td>
                <td className="p-3">{e.staffName ?? "unknown"}</td>
                <td className="p-3 font-mono text-xs">{e.action}</td>
                <td className={`p-3 ${e.outcome === "ok" ? "" : "font-medium text-error"}`}>{e.outcome}</td>
                <td className="p-3 font-mono text-xs">{e.userId ?? "—"}</td>
                <td className="p-3 text-xs text-muted">{Object.keys(e.detail).length ? Object.entries(e.detail).map(([k, v]) => `${k}: ${String(v)}`).join(" · ") : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {more && entries.length > 0 && (
        <button type="button" className={`${btn} mt-3`} onClick={() => void load(entries[entries.length - 1]!.id)}>
          Load older
        </button>
      )}
    </section>
  );
}

function StaffList({ api }: { api: AdminApi }) {
  const load = useCallback(() => api.call<{ staff: Array<Me & { disabled_at: string | null }> }>("GET", "/admin/staff"), [api]);
  const { data, error } = useLoad(load);
  return (
    <section aria-labelledby="staff-title">
      <h1 id="staff-title" className="text-xl font-semibold">
        Staff access
      </h1>
      <p className="mt-1 text-sm text-muted">Who can sign in to this portal, and what their role allows. Adding or removing staff comes later.</p>
      <Problem text={error} />
      <ul className="mt-4 space-y-2">
        {data?.staff.map((s) => (
          <li key={s.id} className={`${card} py-3`}>
            <p className="text-sm font-semibold">
              {s.name} <span className="font-normal text-muted">· {s.email}</span>
            </p>
            <p className="text-sm">{ROLE_LABEL[s.role]}</p>
            <p className="text-xs text-muted">{s.permissions.join(", ")}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
