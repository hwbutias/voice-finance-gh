/** ADMIN-001 part 3a: support cases and disputes, assistant analytics, and system health. */
import { useCallback, useState } from "react";
import { CircleCheck, TriangleAlert } from "lucide-react";
import { formatCedis, pesewas } from "../../../src/money.js";
import type { AdminApi } from "./api";
import { btn, card, primary, Problem, useLoad, when } from "./ui";

const words = (s: string) => s.replace(/_/g, " ");
const pct = (x: number | null) => (x === null ? "—" : `${Math.round(x * 100)}%`);

const REASON: Record<string, string> = {
  cash_not_given: "Agent didn't give the cash",
  money_not_arrived: "Money didn't arrive",
  charged_but_failed: "Charged but the payment failed",
  wrong_amount: "Wrong amount",
  other: "Something else",
};
const STATUS: Record<string, string> = { open: "Open", in_progress: "In progress", waiting_on_provider: "Waiting on the provider", resolved: "Resolved" };
const RESOLUTION: Record<string, string> = {
  provider_confirmed_success: "Provider confirmed it went through",
  provider_reversed: "Provider reversed it to the customer",
  agent_resolved: "Agent settled it with the customer",
  customer_error: "Customer's mistake (explained to them)",
  no_fault_found: "No fault found",
  referred_to_provider: "Referred to the provider's own support",
};

/** "provider_reversed: what happened" → "Provider reversed it to the customer. What happened" */
const resolvedText = (body: string) => {
  const at = body.indexOf(": ");
  const code = at > 0 ? body.slice(0, at) : body;
  return `${RESOLUTION[code] ?? code}. ${at > 0 ? body.slice(at + 2) : ""}`;
};

type Customer = { id: string; name: string; phoneMasked: string | null; closedAt?: string | null };
type Case = {
  id: string;
  reason: string;
  isDispute: boolean;
  note: string | null;
  statusAtReport: string;
  createdAt: string;
  status: string;
  assignedTo: { id: string; name: string } | null;
  resolution: string | null;
  resolvedAt: string | null;
  customer: Customer;
  transactionId: string;
  paymentStatus: string | null;
  amount: number | null;
};
type CaseDetail = Case & {
  notes: Array<{ id: number; kind: string; body: string; staffName: string; at: string }>;
  payment: {
    kind: string;
    recipient: string;
    provider: string;
    providerReference: string | null;
    events: Array<{ to: string; at: string }>;
    providerUpdates: Array<{ status: string; channel: string; at: string }>;
  } | null;
};
type Counts = { unresolved: number; unresolvedDisputes: number; waitingOnProvider: number };

export function Cases({ api, canManage, myId }: { api: AdminApi; canManage: boolean; myId: string }) {
  const [filter, setFilter] = useState<"unresolved" | "disputes" | "resolved">("unresolved");
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(
    () => api.call<{ items: Case[]; counts: Counts }>("GET", filter === "disputes" ? "/admin/cases?status=unresolved&disputes=1" : `/admin/cases?status=${filter}`),
    [api, filter],
  );
  const { data, error, reload } = useLoad(load);
  return (
    <section aria-labelledby="cases-title">
      <h1 id="cases-title" className="text-xl font-semibold">
        Support cases and disputes
      </h1>
      <p className="mt-1 text-sm text-muted">
        Problems customers reported about a payment. Disputes are the ones about money. Staff record what happened and what the provider said; refunds and reversals happen at the provider, never here.
      </p>
      {data && (
        <p className="mt-2 text-sm">
          {data.counts.unresolved} unresolved · {data.counts.unresolvedDisputes} disputes · {data.counts.waitingOnProvider} waiting on a provider
        </p>
      )}
      <div role="tablist" className="mt-3 flex gap-2">
        {(
          [
            ["unresolved", "Unresolved"],
            ["disputes", "Disputes"],
            ["resolved", "Resolved"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={filter === key}
            className={filter === key ? primary : btn}
            onClick={() => {
              setFilter(key);
              setOpen(null);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <Problem text={error} />
      <div className="mt-4 grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] gap-4">
        <ul className="space-y-2" aria-label="Cases">
          {data?.items.length === 0 && <li className="text-sm text-muted">No cases here.</li>}
          {data?.items.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => setOpen(c.id)}
                aria-current={open === c.id ? "true" : undefined}
                className={`w-full rounded-2xl border bg-surface p-4 text-left text-sm hover:border-accent ${open === c.id ? "border-accent" : "border-line"}`}
              >
                <span className="flex justify-between gap-2">
                  <span className="font-semibold">
                    {REASON[c.reason] ?? c.reason}
                    {c.isDispute && <span className="ml-2 rounded-full bg-warning/15 px-2 py-0.5 text-xs font-medium text-warning">dispute</span>}
                  </span>
                  <span className="text-xs text-muted">{when(c.createdAt)}</span>
                </span>
                <span className="mt-1 block">
                  {c.customer.name} · {c.customer.phoneMasked ?? "—"}{c.customer.closedAt ? " · account closed" : ""} · {c.amount !== null ? formatCedis(pesewas(c.amount)) : "—"}
                </span>
                <span className="mt-1 block text-muted">
                  {STATUS[c.status]}
                  {c.assignedTo ? ` · ${c.assignedTo.id === myId ? "you" : c.assignedTo.name}` : " · nobody yet"}
                  {c.resolution ? ` · ${RESOLUTION[c.resolution]}` : ""}
                </span>
              </button>
            </li>
          ))}
        </ul>
        {open ? (
          <CasePanel key={open} api={api} id={open} canManage={canManage} onChanged={() => void reload()} />
        ) : (
          <p className="text-sm text-muted">Choose a case. Opening it is recorded in the audit log.</p>
        )}
      </div>
    </section>
  );
}

function CasePanel({ api, id, canManage, onChanged }: { api: AdminApi; id: string; canManage: boolean; onChanged: () => void }) {
  const load = useCallback(() => api.call<{ case: CaseDetail }>("GET", `/admin/cases/${id}`), [api, id]);
  const { data, error, reload } = useLoad(load);
  const [note, setNote] = useState("");
  const [resolution, setResolution] = useState("");
  const [reason, setReason] = useState("");
  const [sendError, setSendError] = useState<string | null>(null);
  const c = data?.case;
  if (!c) return <Problem text={error} />;
  const act = async (path: string, body: unknown, after?: () => void) => {
    const r = await api.call("POST", `/admin/cases/${id}/${path}`, body);
    if (!r.ok) return setSendError(r.message);
    setSendError(null);
    after?.();
    await reload();
    onChanged();
  };
  const p = c.payment;
  const resolved = c.status === "resolved";
  return (
    <article aria-labelledby="case-title" className={card}>
      <h2 id="case-title" className="text-base font-semibold">
        {REASON[c.reason] ?? c.reason} <span className="font-mono text-xs font-normal text-muted">{c.id}</span>
      </h2>
      <p className="mt-1 text-sm">
        {c.customer.name} · {c.customer.phoneMasked ?? "—"}{c.customer.closedAt ? " · account closed" : ""} · reported {when(c.createdAt)} when the payment was {words(c.statusAtReport)}
      </p>
      {c.note && <blockquote className="mt-2 border-l-2 border-line pl-3 text-sm italic">“{c.note}”</blockquote>}
      {p && (
        <div className="mt-3 rounded-xl bg-canvas p-3 text-sm">
          <p>
            <span className="font-semibold">{c.amount !== null ? formatCedis(pesewas(c.amount)) : ""}</span> {p.kind} to {p.recipient} from {p.provider} · now{" "}
            <span className="font-medium">{words(c.paymentStatus ?? "")}</span> · provider reference <span className="font-mono">{p.providerReference ?? "none"}</span>
          </p>
          <p className="mt-1 text-xs text-muted">
            Provider said: {p.providerUpdates.map((u) => `${u.status} (${words(u.channel)}, ${when(u.at)})`).join(" → ") || "nothing yet"}
          </p>
        </div>
      )}
      <h3 className="mt-4 text-sm font-semibold">Case history</h3>
      <ol className="mt-1 space-y-1 text-sm">
        {c.notes.length === 0 && <li className="text-muted">Nobody has worked on it yet.</li>}
        {c.notes.map((n) => (
          <li key={n.id}>
            <span className="text-muted">
              {when(n.at)} · {n.staffName}:
            </span>{" "}
            {n.kind === "status" ? `moved to ${STATUS[n.body] ?? n.body}` : n.kind === "assigned" ? `assigned to ${n.body}` : n.kind === "resolved" ? `resolved: ${resolvedText(n.body)}` : n.body}
          </li>
        ))}
      </ol>
      {resolved ? (
        <p role="status" className="mt-4 flex items-center gap-2 rounded-xl bg-canvas p-3 text-sm">
          <CircleCheck size={18} className="text-success" aria-hidden /> Resolved {when(c.resolvedAt)}: {RESOLUTION[c.resolution ?? ""]}. A resolved case is closed and can't be changed.
        </p>
      ) : canManage ? (
        <div className="mt-4 space-y-4 border-t border-line pt-4">
          <div className="flex flex-wrap gap-2">
            {c.assignedTo ? (
              <button type="button" className={btn} onClick={() => void act("assign", { to: null })}>
                Unassign
              </button>
            ) : (
              <button type="button" className={btn} onClick={() => void act("assign", { to: "me" })}>
                Take this case
              </button>
            )}
            {(["in_progress", "waiting_on_provider", "open"] as const)
              .filter((s) => s !== c.status)
              .map((s) => (
                <button key={s} type="button" className={btn} onClick={() => void act("status", { status: s })}>
                  Mark {STATUS[s]!.toLowerCase()}
                </button>
              ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void act("notes", { body: note }, () => setNote(""));
            }}
          >
            <label htmlFor="case-note" className="text-sm font-medium">
              Add a note
            </label>
            <textarea id="case-note" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} className="mt-1 w-full rounded-xl border border-line bg-canvas p-3 text-sm" />
            <button type="submit" className={`${btn} mt-1`} disabled={note.trim().length < 2}>
              Add note
            </button>
          </form>
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              void act("resolve", { resolution, reason });
            }}
          >
            <label htmlFor="case-resolution" className="text-sm font-medium">
              Resolve
            </label>
            <select id="case-resolution" value={resolution} onChange={(e) => setResolution(e.target.value)} className="min-h-11 w-full rounded-xl border border-line bg-canvas px-2 text-sm">
              <option value="">Choose what happened</option>
              {Object.entries(RESOLUTION).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <label htmlFor="case-reason" className="sr-only">
              What happened
            </label>
            <textarea id="case-reason" rows={2} maxLength={500} placeholder="What happened (kept in the case and audit log)" value={reason} onChange={(e) => setReason(e.target.value)} className="w-full rounded-xl border border-line bg-canvas p-3 text-sm" />
            <button type="submit" className={primary} disabled={!resolution || reason.trim().length < 5}>
              Resolve case
            </button>
            <p className="text-xs text-muted">This closes the case for good. It doesn't move money: any refund or reversal is done by the provider.</p>
          </form>
          <Problem text={sendError} />
        </div>
      ) : (
        <p className="mt-4 text-sm text-muted">Your role can read cases but not work on them.</p>
      )}
    </article>
  );
}

type Rate = { key: string; total: number; understood: number; rate: number };
type Analytics = {
  days: number;
  total: number;
  outcomes: Record<string, number>;
  byLanguage: Rate[];
  byInterpreter: Rate[];
  byDay: Rate[];
  intents: Array<{ intent: string; count: number }>;
  categoryCorrections: number;
};
type FeatureUse = { days: number; accounts: number; areas: Array<{ area: string; accounts: number; uses: number }> };
const AREA: Record<string, string> = {
  home: "Home",
  activity: "Activity",
  automation: "Automatic transfers",
  bills: "Bills, airtime and data",
  insights: "Insights",
  cash: "Cash at an agent",
  scan: "Scan to pay",
  agent: "Agent mode",
  business: "Business mode",
  assistant: "Voice and text assistant",
  voice_twi: "Assistant in Twi",
};
const OUTCOME: Record<string, string> = {
  understood: "Understood",
  unclear: "Not understood",
  declined: "Declined (not something it helps with)",
  too_many: "Too many things at once",
  busy: "Busy",
  unavailable: "Unavailable",
  rate_limited: "Too many requests",
};

export function Analytics({ api }: { api: AdminApi }) {
  const [days, setDays] = useState(30);
  const load = useCallback(() => api.call<{ analytics: Analytics; featureUse?: FeatureUse }>("GET", `/admin/analytics?days=${days}`), [api, days]);
  const { data, error } = useLoad(load);
  const a = data?.analytics;
  const use = data?.featureUse;
  const Bar = ({ r, label }: { r: Rate; label: string }) => (
    <li className="text-sm">
      <span className="flex justify-between">
        <span>{label}</span>
        <span className="tabular-nums text-muted">
          {pct(r.rate)} understood · {r.total} requests
        </span>
      </span>
      <span className="mt-1 block h-2 rounded-full bg-line" aria-hidden>
        <span className="block h-2 rounded-full bg-brand" style={{ width: `${Math.round(r.rate * 100)}%` }} />
      </span>
    </li>
  );
  return (
    <section aria-labelledby="analytics-title">
      <h1 id="analytics-title" className="text-xl font-semibold">
        Language and AI
      </h1>
      <p className="mt-1 text-sm text-muted">
        What the text assistant made of customers' requests: counts only, never the words. The demo uses keyword rules, not an AI service. Speech recognition results come once a speech service is chosen.
      </p>
      <label className="mt-3 flex items-center gap-2 text-sm">
        Period
        <select value={days} onChange={(e) => setDays(Number(e.target.value))} className="min-h-10 rounded-xl border border-line bg-surface px-2">
          <option value={7}>Last 7 days</option>
          <option value={30}>Last 30 days</option>
          <option value={90}>Last 90 days</option>
        </select>
      </label>
      <Problem text={error} />
      {a && (
        <div className="mt-4 grid grid-cols-2 gap-4">
          <div className={card}>
            <h2 className="text-sm font-semibold">Results ({a.total} requests)</h2>
            <ul className="mt-2 space-y-1 text-sm">
              {a.total === 0 && <li className="text-muted">No requests yet.</li>}
              {Object.entries(a.outcomes).map(([k, n]) => (
                <li key={k} className="flex justify-between">
                  <span className={k === "understood" ? "" : "text-warning"}>{OUTCOME[k] ?? k}</span>
                  <span className="tabular-nums">{n}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className={card}>
            <h2 className="text-sm font-semibold">By language</h2>
            <ul className="mt-2 space-y-3">
              {a.byLanguage.map((r) => (
                <Bar key={r.key} r={r} label={r.key === "tw" ? "Twi" : "English"} />
              ))}
            </ul>
            <p className="mt-3 text-xs text-muted">Language as the assistant detected it (or the customer's chosen language when it understood nothing).</p>
          </div>
          <div className={card}>
            <h2 className="text-sm font-semibold">What people asked for</h2>
            <ul className="mt-2 space-y-1 text-sm">
              {a.intents.map((i) => (
                <li key={i.intent} className="flex justify-between">
                  <span>{words(i.intent)}</span>
                  <span className="tabular-nums">{i.count}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className={card}>
            <h2 className="text-sm font-semibold">Other signs of errors</h2>
            <p className="mt-2 text-sm">
              Spending categories customers corrected: <span className="font-semibold tabular-nums">{a.categoryCorrections}</span>
            </p>
            <h3 className="mt-3 text-sm font-semibold">By assistant</h3>
            <ul className="mt-2 space-y-3">
              {a.byInterpreter.map((r) => (
                <Bar key={r.key} r={r} label={r.key === "demo_rules" ? "Demo keyword rules (no AI)" : r.key === "ai" ? "AI service" : r.key} />
              ))}
            </ul>
          </div>
          {use && (
            <div className={`${card} col-span-2`}>
              <h2 className="text-sm font-semibold">Feature use ({use.accounts} {use.accounts === 1 ? "account" : "accounts"})</h2>
              <p className="mt-1 text-xs text-muted">
                The app is free during the pilot (decision 11). These totals show which parts people use, for the price interviews. Counts only: no amounts, names or words, and no single customer's counts.
              </p>
              <table className="mt-2 w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted">
                    <th className="py-1 font-medium">Area</th>
                    <th className="py-1 text-right font-medium">Accounts</th>
                    <th className="py-1 text-right font-medium">Share of accounts</th>
                    <th className="py-1 text-right font-medium">Times opened</th>
                  </tr>
                </thead>
                <tbody>
                  {use.areas.map((r) => (
                    <tr key={r.area} className="border-t border-line">
                      <td className="py-1">{AREA[r.area] ?? r.area}</td>
                      <td className="py-1 text-right tabular-nums">{r.accounts}</td>
                      <td className="py-1 text-right tabular-nums">{use.accounts ? pct(r.accounts / use.accounts) : "–"}</td>
                      <td className="py-1 text-right tabular-nums">{r.uses}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

type Health = {
  checkedAt: string;
  database: { ok: boolean; schemaVersion: number; latestVersion: number };
  server: { uptimeSeconds: number; memoryMb: number; node: string };
  backup?: { lastOkAt: string | null; lastFailedAt: string | null };
  providers: Array<{ provider: string; last24h: { total: number; successful: number; failed: number; open: number }; successRate: number | null; lastUpdate: string | null; simulated: boolean; state: "ok" | "degraded" | "no_traffic" }>;
  openCases: Counts;
};

/** Encrypted daily backups (decision 8): fine when the last one worked within about a day. */
function BackupCard({ backup, checkedAt }: { backup: Health["backup"]; checkedAt: string }) {
  const ok = backup?.lastOkAt ?? null;
  const failed = backup?.lastFailedAt ?? null;
  const fresh = ok !== null && Date.parse(checkedAt) - Date.parse(ok) < 26 * 3_600_000 && (failed === null || failed < ok);
  return (
    <div className={card}>
      <p className="text-sm text-muted">Backups</p>
      <p className={`mt-1 text-lg font-semibold ${fresh ? "text-success" : "text-error"}`}>{fresh ? "Up to date" : ok === null ? "None yet" : "Needs a look"}</p>
      <p className="text-xs text-muted">
        {ok ? `Last: ${when(ok)}` : "Set VF_BACKUP_DIR and VF_BACKUP_KEY"}
        {failed && (!ok || failed > ok) ? ` · failed ${when(failed)}` : ""}
      </p>
    </div>
  );
}

export function HealthPage({ api }: { api: AdminApi }) {
  const load = useCallback(() => api.call<{ health: Health }>("GET", "/admin/health"), [api]);
  const { data, error, reload } = useLoad(load);
  const h = data?.health;
  const STATE = { ok: "OK", degraded: "Needs a look", no_traffic: "No payments in 24 hours" } as const;
  return (
    <section aria-labelledby="health-title">
      <div className="flex items-start justify-between">
        <div>
          <h1 id="health-title" className="text-xl font-semibold">
            System health
          </h1>
          <p className="mt-1 text-sm text-muted">From what this server records. Providers are simulated in development. Backups come from the nightly encrypted backup job; outside uptime checks are set up on the Ghana server (docs/DEPLOY-GHANA.md).</p>
        </div>
        <button type="button" className={btn} onClick={() => void reload()}>
          Refresh
        </button>
      </div>
      <Problem text={error} />
      {h && (
        <>
          <div className="mt-4 grid grid-cols-4 gap-4">
            <div className={card}>
              <p className="text-sm text-muted">Database</p>
              <p className={`mt-1 text-lg font-semibold ${h.database.ok && h.database.schemaVersion === h.database.latestVersion ? "text-success" : "text-error"}`}>
                {h.database.ok ? "Reachable" : "Not reachable"}
              </p>
              <p className="text-xs text-muted">
                Schema {h.database.schemaVersion} of {h.database.latestVersion}
              </p>
            </div>
            <BackupCard backup={h.backup} checkedAt={h.checkedAt} />
            <div className={card}>
              <p className="text-sm text-muted">Server</p>
              <p className="mt-1 text-lg font-semibold">Up {Math.round(h.server.uptimeSeconds / 60)} min</p>
              <p className="text-xs text-muted">
                {h.server.memoryMb} MB · Node {h.server.node}
              </p>
            </div>
            <div className={card}>
              <p className="text-sm text-muted">Support</p>
              <p className="mt-1 text-lg font-semibold">{h.openCases.unresolved} open cases</p>
              <p className="text-xs text-muted">{h.openCases.waitingOnProvider} waiting on a provider</p>
            </div>
          </div>
          <div className="mt-4 overflow-x-auto rounded-2xl border border-line bg-surface">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-muted">
                <tr>
                  <th className="p-3 font-medium">Provider</th>
                  <th className="p-3 font-medium">State</th>
                  <th className="p-3 text-right font-medium">Payments, 24 h</th>
                  <th className="p-3 text-right font-medium">Success rate</th>
                  <th className="p-3 text-right font-medium">Not final</th>
                  <th className="p-3 font-medium">Last provider update</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {h.providers.map((p) => (
                  <tr key={p.provider}>
                    <td className="p-3">
                      {p.provider}
                      {p.simulated ? <span className="ml-1 text-xs text-muted">(simulated)</span> : null}
                    </td>
                    <td className={`p-3 ${p.state === "degraded" ? "font-medium text-warning" : p.state === "ok" ? "text-success" : "text-muted"}`}>
                      {p.state === "degraded" && <TriangleAlert size={14} className="mr-1 inline" aria-hidden />}
                      {STATE[p.state]}
                    </td>
                    <td className="p-3 text-right tabular-nums">{p.last24h.total}</td>
                    <td className="p-3 text-right tabular-nums">{pct(p.successRate)}</td>
                    <td className="p-3 text-right tabular-nums">{p.last24h.open}</td>
                    <td className="p-3">{when(p.lastUpdate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-muted">"Needs a look" means under 80% of finished payments succeeded, or more than 3 aren't final (thresholds are placeholders). Checked {when(h.checkedAt)}.</p>
        </>
      )}
    </section>
  );
}
