/** ADMIN-001 part 3b: feature switches, service notices, compliance records and staff access. */
import { useCallback, useState, type FormEvent } from "react";
import { Lock } from "lucide-react";
import { COMPLIANCE_STATUSES } from "../../../src/admin/controls.js";
import { STAFF_ROLES, type Permission, type StaffRole } from "../../../src/admin/roles.js";
import type { AdminApi } from "./api";
import { btn, card, primary, Problem, ROLE_LABEL, useLoad, when } from "./ui";

const input = "min-h-11 w-full rounded-xl border border-line bg-surface px-3 text-sm";
const label = "text-sm font-medium";

// ---------------------------------------------------------------------------
// Feature switches

type Flag = { key: string; label: string; description: string; locked: string | null; on: boolean; defaultOn: boolean; changedBy: string | null; changedAt: string | null };
type FlagChange = { id: number; key: string; on: boolean; reason: string; by: string; at: string };

export function FeatureSwitches({ api, canManage }: { api: AdminApi; canManage: boolean }) {
  const load = useCallback(() => api.call<{ flags: Flag[]; history: FlagChange[] }>("GET", "/admin/flags"), [api]);
  const { data, error, reload } = useLoad(load);
  const [editing, setEditing] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  const save = async (flag: Flag) => {
    const r = await api.call("POST", `/admin/flags/${flag.key}`, { on: !flag.on, reason });
    if (!r.ok) return setProblem(r.message);
    setEditing(null);
    setReason("");
    setProblem(null);
    void reload();
  };
  const labelOf = (key: string) => data?.flags.find((f) => f.key === key)?.label ?? key;

  return (
    <section aria-labelledby="flags-title">
      <h1 id="flags-title" className="text-xl font-semibold">
        Feature switches
      </h1>
      <p className="mt-1 text-sm text-muted">
        Turn a customer feature off during an outage or a problem, and back on. Switching off never touches payments already sent. Live capabilities stay locked until their release requirements are met (PRD: features are switched on
        progressively).
      </p>
      <Problem text={error} />
      <ul className="mt-4 space-y-2">
        {data?.flags.map((f) => (
          <li key={f.key} className={card}>
            <div className="flex flex-wrap items-start gap-3">
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{f.label}</p>
                <p className="mt-0.5 text-sm text-muted">{f.description}</p>
                {f.locked && (
                  <p className="mt-1 flex items-start gap-1.5 text-sm text-muted">
                    <Lock size={14} className="mt-0.5 shrink-0" aria-hidden /> Locked: {f.locked}
                  </p>
                )}
                {f.changedAt && (
                  <p className="mt-1 text-xs text-muted">
                    Last changed by {f.changedBy}, {when(f.changedAt)}
                  </p>
                )}
              </div>
              <span className={`rounded-full px-3 py-1 text-sm font-semibold ${f.on ? "bg-success/10 text-success" : "bg-line text-muted"}`}>{f.on ? "On" : "Off"}</span>
              {canManage && !f.locked && editing !== f.key && (
                <button
                  type="button"
                  className={btn}
                  onClick={() => {
                    setEditing(f.key);
                    setReason("");
                    setProblem(null);
                  }}
                >
                  {f.on ? "Switch off" : "Switch on"}
                </button>
              )}
            </div>
            {editing === f.key && (
              <form
                className="mt-3 space-y-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void save(f);
                }}
              >
                <label htmlFor={`reason-${f.key}`} className={label}>
                  Why? (kept in the history)
                </label>
                <input id={`reason-${f.key}`} className={input} value={reason} onChange={(e) => setReason(e.target.value)} />
                <div className="flex gap-2">
                  <button type="submit" className={primary} disabled={reason.trim().length < 5}>
                    {f.on ? `Switch off ${f.label.toLowerCase()}` : `Switch on ${f.label.toLowerCase()}`}
                  </button>
                  <button type="button" className={btn} onClick={() => setEditing(null)}>
                    Cancel
                  </button>
                </div>
                <Problem text={problem} />
              </form>
            )}
          </li>
        ))}
      </ul>
      <h2 className="mt-6 font-semibold">History</h2>
      {data && data.history.length === 0 && <p className="mt-1 text-sm text-muted">No changes yet: everything is as it started.</p>}
      <ul className="mt-2 space-y-1 text-sm">
        {data?.history.map((h) => (
          <li key={h.id}>
            <span className="text-muted">{when(h.at)} · </span>
            {h.by} switched <strong>{labelOf(h.key)}</strong> {h.on ? "on" : "off"}: {h.reason}
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Service notices

type Notice = {
  id: string;
  state: "draft" | "live" | "ended" | "withdrawn";
  titleEn: string;
  bodyEn: string;
  titleTw: string | null;
  bodyTw: string | null;
  providerId: string | null;
  days: number;
  createdBy: { id: string; name: string };
  createdAt: string;
  publishedBy: string | null;
  publishedAt: string | null;
  endsAt: string | null;
  withdrawnBy: string | null;
  withdrawnAt: string | null;
};
const NOTICE_STATE: Record<Notice["state"], string> = { draft: "Draft: waiting for a second person", live: "Live", ended: "Ended", withdrawn: "Withdrawn" };

export function Notices({ api, canManage, myId }: { api: AdminApi; canManage: boolean; myId: string }) {
  const load = useCallback(() => api.call<{ notices: Notice[]; providers: string[] }>("GET", "/admin/notices"), [api]);
  const { data, error, reload } = useLoad(load);
  const [form, setForm] = useState({ title_en: "", body_en: "", title_tw: "", body_tw: "", provider_id: "", days: "2" });
  const [problem, setProblem] = useState<string | null>(null);
  const [withdrawing, setWithdrawing] = useState<string | null>(null);
  const [reason, setReason] = useState("");

  const create = async (e: FormEvent) => {
    e.preventDefault();
    const r = await api.call("POST", "/admin/notices", {
      title_en: form.title_en,
      body_en: form.body_en,
      ...(form.title_tw.trim() || form.body_tw.trim() ? { title_tw: form.title_tw, body_tw: form.body_tw } : {}),
      ...(form.provider_id ? { provider_id: form.provider_id } : {}),
      days: Number(form.days),
    });
    if (!r.ok) return setProblem(r.message);
    setProblem(null);
    setForm({ title_en: "", body_en: "", title_tw: "", body_tw: "", provider_id: "", days: "2" });
    void reload();
  };
  const act = async (path: string, body?: unknown) => {
    const r = await api.call("POST", path, body);
    setProblem(r.ok ? null : r.message);
    setWithdrawing(null);
    setReason("");
    void reload();
  };
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });

  return (
    <section aria-labelledby="notices-title">
      <h1 id="notices-title" className="text-xl font-semibold">
        Service notices
      </h1>
      <p className="mt-1 text-sm text-muted">
        Short notices customers see at the top of their notifications in the app (for example, a provider outage). One person writes a notice and a different person checks and publishes it. A notice can't contain links, phone numbers or
        short codes (scammers copy official messages) and must never ask for a PIN. SMS and push come once a provider is chosen.
      </p>
      <Problem text={error} />
      {canManage && (
        <form onSubmit={(e) => void create(e)} className={`${card} mt-4 space-y-3`} aria-labelledby="new-notice">
          <h2 id="new-notice" className="font-semibold">
            Write a notice
          </h2>
          <div>
            <label htmlFor="notice-title-en" className={label}>
              Title (English)
            </label>
            <input id="notice-title-en" className={input} value={form.title_en} onChange={set("title_en")} maxLength={80} />
          </div>
          <div>
            <label htmlFor="notice-body-en" className={label}>
              Text (English)
            </label>
            <textarea id="notice-body-en" className={`${input} min-h-20 py-2`} value={form.body_en} onChange={set("body_en")} maxLength={400} />
          </div>
          <details className="text-sm">
            <summary className="cursor-pointer font-medium">Twi version (optional; have a native speaker check it)</summary>
            <div className="mt-2 space-y-2">
              <label htmlFor="notice-title-tw" className={label}>
                Title (Twi)
              </label>
              <input id="notice-title-tw" className={input} value={form.title_tw} onChange={set("title_tw")} maxLength={80} />
              <label htmlFor="notice-body-tw" className={label}>
                Text (Twi)
              </label>
              <textarea id="notice-body-tw" className={`${input} min-h-20 py-2`} value={form.body_tw} onChange={set("body_tw")} maxLength={400} />
            </div>
          </details>
          <div className="flex flex-wrap gap-3">
            <div>
              <label htmlFor="notice-provider" className={label}>
                Who sees it
              </label>
              <select id="notice-provider" className={input} value={form.provider_id} onChange={set("provider_id")}>
                <option value="">All customers</option>
                {data?.providers.map((p) => (
                  <option key={p} value={p}>
                    Customers with a {p} account
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="notice-days" className={label}>
                Shown for
              </label>
              <select id="notice-days" className={input} value={form.days} onChange={set("days")}>
                {[1, 2, 3, 7, 14].map((d) => (
                  <option key={d} value={d}>
                    {d === 1 ? "1 day" : `${d} days`}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <button type="submit" className={primary} disabled={form.title_en.trim().length < 3 || form.body_en.trim().length < 10}>
            Save as draft
          </button>
          <Problem text={problem} />
        </form>
      )}
      {data && data.notices.length === 0 && <p className="mt-4 text-sm text-muted">No notices yet.</p>}
      <ul className="mt-4 space-y-2" aria-label="Notices">
        {data?.notices.map((n) => (
          <li key={n.id} className={card}>
            <div className="flex flex-wrap items-baseline gap-2">
              <p className="flex-1 font-semibold">{n.titleEn}</p>
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${n.state === "live" ? "bg-success/10 text-success" : n.state === "draft" ? "bg-warning/10 text-warning" : "bg-line text-muted"}`}>
                {NOTICE_STATE[n.state]}
              </span>
            </div>
            <p className="mt-1 text-sm">{n.bodyEn}</p>
            {n.titleTw && (
              <p className="mt-1 text-sm text-muted">
                Twi: <strong>{n.titleTw}</strong> {n.bodyTw}
              </p>
            )}
            <p className="mt-2 text-xs text-muted">
              {n.providerId ? `Customers with a ${n.providerId} account` : "All customers"} · {n.days === 1 ? "1 day" : `${n.days} days`} · written by {n.createdBy.name}, {when(n.createdAt)}
              {n.publishedBy && ` · published by ${n.publishedBy}, ${when(n.publishedAt)}, until ${when(n.endsAt)}`}
              {n.withdrawnBy && ` · withdrawn by ${n.withdrawnBy}, ${when(n.withdrawnAt)}`}
            </p>
            {canManage && (n.state === "draft" || n.state === "live") && (
              <div className="mt-3 flex flex-wrap gap-2">
                {n.state === "draft" &&
                  (n.createdBy.id === myId ? (
                    <p className="text-sm text-muted">Someone else checks and publishes this.</p>
                  ) : (
                    <button type="button" className={primary} onClick={() => void act(`/admin/notices/${n.id}/publish`)}>
                      Publish to customers
                    </button>
                  ))}
                {withdrawing === n.id ? (
                  <form
                    className="flex w-full flex-wrap gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void act(`/admin/notices/${n.id}/withdraw`, { reason });
                    }}
                  >
                    <label htmlFor={`withdraw-${n.id}`} className="sr-only">
                      Why withdraw it?
                    </label>
                    <input id={`withdraw-${n.id}`} className={`${input} flex-1`} placeholder="Why withdraw it?" value={reason} onChange={(e) => setReason(e.target.value)} />
                    <button type="submit" className={btn} disabled={reason.trim().length < 5}>
                      Withdraw
                    </button>
                  </form>
                ) : (
                  <button type="button" className={btn} onClick={() => setWithdrawing(n.id)}>
                    Withdraw…
                  </button>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Compliance

type RegisterItem = { key: string; label: string; status: (typeof COMPLIANCE_STATUSES)[number]; note: string | null; updatedBy: string | null; updatedAt: string | null; history: Array<{ status: string; note: string; by: string; at: string }> };
type Consents = { accounts: { active: number; expiringIn30Days: number; expired: number; revokedByCustomer: number }; mandates: { active: number; expiringIn30Days: number; suspended: number } };
type Report = { from: string; to: string; payments: Record<string, number>; complaints: { opened: number; disputesOpened: number; resolved: Record<string, number> }; fraud: { reports: Record<string, number>; automaticPauses: number; reviewsDecided: Record<string, number> }; staff: { refusedActions: number; failedSignIns: number; accessChanges: number } };

const COMPLIANCE_STATUS: Record<RegisterItem["status"], string> = { not_started: "Not started", in_progress: "In progress", waiting_on_advice: "Waiting on advice", documented: "Documented" };
const words = (s: string) => s.replace(/_/g, " ");
const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/** The report as rows of (section, item, count), for the screen and the CSV download. */
function reportRows(r: Report): Array<[string, string, number]> {
  const rows: Array<[string, string, number]> = [];
  const add = (section: string, group: Record<string, number>) => Object.entries(group).forEach(([k, n]) => rows.push([section, words(k), n]));
  add("Payments by status", r.payments);
  rows.push(["Complaints", "opened", r.complaints.opened], ["Complaints", "disputes opened", r.complaints.disputesOpened]);
  add("Complaints resolved", r.complaints.resolved);
  add("Fraud reports by reason", r.fraud.reports);
  rows.push(["Fraud", "automatic pauses", r.fraud.automaticPauses]);
  add("Fraud reviews decided", r.fraud.reviewsDecided);
  rows.push(["Staff", "refused actions", r.staff.refusedActions], ["Staff", "failed sign-ins", r.staff.failedSignIns], ["Staff", "access changes", r.staff.accessChanges]);
  return rows;
}

export function Compliance({ api, canManage }: { api: AdminApi; canManage: boolean }) {
  const load = useCallback(() => api.call<{ register: RegisterItem[]; consents: Consents }>("GET", "/admin/compliance"), [api]);
  const { data, error, reload } = useLoad(load);
  const [editing, setEditing] = useState<string | null>(null);
  const [status, setStatus] = useState<RegisterItem["status"]>("in_progress");
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const today = new Date();
  const [from, setFrom] = useState(isoDay(new Date(today.getTime() - 30 * 86_400_000)));
  const [to, setTo] = useState(isoDay(new Date(today.getTime() + 86_400_000)));
  const [report, setReport] = useState<Report | null>(null);

  const save = async (key: string) => {
    const r = await api.call("POST", `/admin/compliance/${key}`, { status, note });
    if (!r.ok) return setProblem(r.message);
    setProblem(null);
    setEditing(null);
    void reload();
  };
  const run = async () => {
    const r = await api.call<{ report: Report }>("GET", `/admin/compliance/report?from=${from}&to=${to}`);
    if (!r.ok) return setProblem(r.message);
    setProblem(null);
    setReport(r.body.report);
  };
  const download = () => {
    if (!report) return;
    const csv = [["section", "item", "count"], ...reportRows(report)].map((row) => row.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = `compliance-report-${report.from}-to-${report.to}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const c = data?.consents;
  return (
    <section aria-labelledby="compliance-title">
      <h1 id="compliance-title" className="text-xl font-semibold">
        Compliance
      </h1>
      <p className="mt-1 text-sm text-muted">
        The regulatory register records the compliance team's progress and where the evidence is kept. It doesn't decide anything: licensing, retention periods and the partner model still need professional assessment.
      </p>
      <Problem text={error} />
      {c && (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className={card}>
            <p className="text-sm text-muted">Account access consents</p>
            <p className="mt-1 text-lg font-semibold">{c.accounts.active} active</p>
            <p className="text-xs text-muted">
              {c.accounts.expiringIn30Days} expire within 30 days · {c.accounts.expired} expired · {c.accounts.revokedByCustomer} withdrawn by customers
            </p>
          </div>
          <div className={card}>
            <p className="text-sm text-muted">Automatic-transfer mandates</p>
            <p className="mt-1 text-lg font-semibold">{c.mandates.active} active</p>
            <p className="text-xs text-muted">
              {c.mandates.expiringIn30Days} expire within 30 days · {c.mandates.suspended} rules suspended
            </p>
          </div>
        </div>
      )}

      <h2 className="mt-6 font-semibold">Regulatory register</h2>
      <ul className="mt-2 space-y-2" aria-label="Regulatory register">
        {data?.register.map((item) => (
          <li key={item.key} className={`${card} py-4`}>
            <div className="flex flex-wrap items-baseline gap-2">
              <p className="flex-1 font-medium">{item.label}</p>
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${item.status === "documented" ? "bg-success/10 text-success" : item.status === "not_started" ? "bg-line text-muted" : "bg-warning/10 text-warning"}`}>
                {COMPLIANCE_STATUS[item.status]}
              </span>
            </div>
            {item.note && (
              <p className="mt-1 text-sm">
                {item.note} <span className="text-xs text-muted">({item.updatedBy}, {when(item.updatedAt)})</span>
              </p>
            )}
            {item.history.length > 1 && (
              <details className="mt-1 text-xs text-muted">
                <summary className="cursor-pointer">Earlier entries ({item.history.length - 1})</summary>
                <ul className="mt-1 space-y-0.5">
                  {item.history.slice(1).map((h, i) => (
                    <li key={i}>
                      {when(h.at)} · {h.by}: {COMPLIANCE_STATUS[h.status as RegisterItem["status"]]}. {h.note}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {canManage &&
              (editing === item.key ? (
                <form
                  className="mt-3 space-y-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void save(item.key);
                  }}
                >
                  <label htmlFor={`status-${item.key}`} className={label}>
                    Status
                  </label>
                  <select id={`status-${item.key}`} className={input} value={status} onChange={(e) => setStatus(e.target.value as RegisterItem["status"])}>
                    {COMPLIANCE_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {COMPLIANCE_STATUS[s]}
                      </option>
                    ))}
                  </select>
                  <label htmlFor={`note-${item.key}`} className={label}>
                    What was done, and where the evidence is
                  </label>
                  <textarea id={`note-${item.key}`} className={`${input} min-h-16 py-2`} value={note} onChange={(e) => setNote(e.target.value)} />
                  <div className="flex gap-2">
                    <button type="submit" className={primary} disabled={note.trim().length < 5}>
                      Save
                    </button>
                    <button type="button" className={btn} onClick={() => setEditing(null)}>
                      Cancel
                    </button>
                  </div>
                  <Problem text={problem} />
                </form>
              ) : (
                <button
                  type="button"
                  className={`${btn} mt-2`}
                  onClick={() => {
                    setEditing(item.key);
                    setStatus(item.status === "not_started" ? "in_progress" : item.status);
                    setNote("");
                    setProblem(null);
                  }}
                >
                  Record progress
                </button>
              ))}
          </li>
        ))}
      </ul>

      <h2 className="mt-6 font-semibold">Period report</h2>
      <p className="mt-1 text-sm text-muted">Counts only, with no names or numbers. Running it is recorded in the audit log.</p>
      <div className="mt-2 flex flex-wrap items-end gap-2">
        <div>
          <label htmlFor="report-from" className={label}>
            From
          </label>
          <input id="report-from" type="date" className={input} value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div>
          <label htmlFor="report-to" className={label}>
            Up to (not including)
          </label>
          <input id="report-to" type="date" className={input} value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        <button type="button" className={primary} onClick={() => void run()}>
          Run report
        </button>
        {report && (
          <button type="button" className={btn} onClick={download}>
            Download CSV
          </button>
        )}
      </div>
      {!editing && <Problem text={problem} />}
      {report && (
        <table className="mt-3 w-full text-sm">
          <caption className="sr-only">
            Report {report.from} to {report.to}
          </caption>
          <thead>
            <tr className="text-left text-xs text-muted">
              <th className="py-1 font-medium">Section</th>
              <th className="py-1 font-medium">Item</th>
              <th className="py-1 text-right font-medium">Count</th>
            </tr>
          </thead>
          <tbody>
            {reportRows(report).map(([section, item, n], i) => (
              <tr key={i} className="border-t border-line">
                <td className="py-1.5 text-muted">{section}</td>
                <td className="py-1.5">{item}</td>
                <td className="py-1.5 text-right tabular-nums">{n}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Staff access

type StaffMember = { id: string; name: string; email: string; role: StaffRole; permissions: Permission[]; disabled_at: string | null };
type StaffChange = { id: number; change: string; detail: Record<string, unknown>; reason: string; staff: string; by: string; at: string };

const changeText = (c: StaffChange) =>
  c.change === "added"
    ? `${c.by} added ${c.staff} as ${ROLE_LABEL[c.detail.role as StaffRole] ?? c.detail.role}`
    : c.change === "role"
      ? `${c.by} changed ${c.staff} from ${ROLE_LABEL[c.detail.from as StaffRole]} to ${ROLE_LABEL[c.detail.to as StaffRole]}`
      : `${c.by} ${c.change} ${c.staff}'s access`;

export function StaffAccess({ api, canManage, myId }: { api: AdminApi; canManage: boolean; myId: string }) {
  const load = useCallback(() => api.call<{ staff: StaffMember[]; history: StaffChange[] }>("GET", "/admin/staff"), [api]);
  const { data, error, reload } = useLoad(load);
  const [form, setForm] = useState({ name: "", email: "", role: "support" as StaffRole, reason: "" });
  const [editing, setEditing] = useState<{ id: string; action: "role" | "disable" | "enable" } | null>(null);
  const [role, setRole] = useState<StaffRole>("support");
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    const r = await api.call("POST", "/admin/staff", form);
    if (!r.ok) return setProblem(r.message);
    setProblem(null);
    setForm({ name: "", email: "", role: "support", reason: "" });
    void reload();
  };
  const change = async () => {
    if (!editing) return;
    const r = await api.call("POST", `/admin/staff/${editing.id}/${editing.action}`, editing.action === "role" ? { role, reason } : { reason });
    if (!r.ok) return setProblem(r.message);
    setProblem(null);
    setEditing(null);
    void reload();
  };

  return (
    <section aria-labelledby="staff-title">
      <h1 id="staff-title" className="text-xl font-semibold">
        Staff access
      </h1>
      <p className="mt-1 text-sm text-muted">
        Who can sign in to this portal, and what their role allows.{" "}
        {canManage
          ? "Staff records are never deleted: disabling someone ends their sessions at once. No one can change their own access; a role change signs the person out so the new role applies at once."
          : "Only the super administrator changes staff access."}
      </p>
      <Problem text={error} />
      {canManage && (
        <form onSubmit={(e) => void add(e)} className={`${card} mt-4 grid gap-3 sm:grid-cols-2`} aria-labelledby="add-staff">
          <h2 id="add-staff" className="font-semibold sm:col-span-2">
            Add a staff member
          </h2>
          <div>
            <label htmlFor="new-name" className={label}>
              Name
            </label>
            <input id="new-name" className={input} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div>
            <label htmlFor="new-email" className={label}>
              Work email
            </label>
            <input id="new-email" type="email" className={input} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </div>
          <div>
            <label htmlFor="new-role" className={label}>
              Role
            </label>
            <select id="new-role" className={input} value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as StaffRole })}>
              {STAFF_ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABEL[r]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="new-reason" className={label}>
              Why? (kept in the history)
            </label>
            <input id="new-reason" className={input} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
          </div>
          <div className="sm:col-span-2">
            <button type="submit" className={primary} disabled={!form.name.trim() || !form.email.includes("@") || form.reason.trim().length < 5}>
              Add staff member
            </button>
          </div>
          {!editing && (
            <div className="sm:col-span-2">
              <Problem text={problem} />
            </div>
          )}
        </form>
      )}
      <ul className="mt-4 space-y-2" aria-label="Staff">
        {data?.staff.map((s) => (
          <li key={s.id} className={`${card} py-3 ${s.disabled_at ? "opacity-70" : ""}`}>
            <div className="flex flex-wrap items-baseline gap-2">
              <p className="flex-1 text-sm font-semibold">
                {s.name} <span className="font-normal text-muted">· {s.email}</span>
                {s.id === myId && <span className="font-normal text-muted"> · you</span>}
              </p>
              {s.disabled_at && <span className="rounded-full bg-line px-2.5 py-0.5 text-xs font-semibold text-muted">Disabled {when(s.disabled_at)}</span>}
            </div>
            <p className="text-sm">{ROLE_LABEL[s.role]}</p>
            <p className="text-xs text-muted">{s.permissions.join(", ")}</p>
            {canManage && s.id !== myId && editing?.id !== s.id && (
              <div className="mt-2 flex flex-wrap gap-2">
                {s.disabled_at ? (
                  <button type="button" className={btn} onClick={() => (setEditing({ id: s.id, action: "enable" }), setReason(""), setProblem(null))}>
                    Re-enable…
                  </button>
                ) : (
                  <>
                    <button type="button" className={btn} onClick={() => (setEditing({ id: s.id, action: "role" }), setRole(s.role), setReason(""), setProblem(null))}>
                      Change role…
                    </button>
                    <button type="button" className={btn} onClick={() => (setEditing({ id: s.id, action: "disable" }), setReason(""), setProblem(null))}>
                      Disable access…
                    </button>
                  </>
                )}
              </div>
            )}
            {editing?.id === s.id && (
              <form
                className="mt-3 flex flex-wrap items-end gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void change();
                }}
              >
                {editing.action === "role" && (
                  <div>
                    <label htmlFor={`role-${s.id}`} className={label}>
                      New role
                    </label>
                    <select id={`role-${s.id}`} className={input} value={role} onChange={(e) => setRole(e.target.value as StaffRole)}>
                      {STAFF_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {ROLE_LABEL[r]}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div className="min-w-48 flex-1">
                  <label htmlFor={`why-${s.id}`} className={label}>
                    Why?
                  </label>
                  <input id={`why-${s.id}`} className={input} value={reason} onChange={(e) => setReason(e.target.value)} />
                </div>
                <button type="submit" className={primary} disabled={reason.trim().length < 5 || (editing.action === "role" && role === s.role)}>
                  {editing.action === "role" ? "Change role" : editing.action === "disable" ? "Disable access" : "Re-enable access"}
                </button>
                <button type="button" className={btn} onClick={() => setEditing(null)}>
                  Cancel
                </button>
                <div className="w-full">
                  <Problem text={problem} />
                </div>
              </form>
            )}
          </li>
        ))}
      </ul>
      {data && data.history.length > 0 && (
        <>
          <h2 className="mt-6 font-semibold">Changes</h2>
          <ul className="mt-2 space-y-1 text-sm">
            {data.history.map((c) => (
              <li key={c.id}>
                <span className="text-muted">{when(c.at)} · </span>
                {changeText(c)}: {c.reason}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
