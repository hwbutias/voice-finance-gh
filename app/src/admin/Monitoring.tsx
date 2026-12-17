/** ADMIN-001 part 2: read-only monitoring pages (masked). Nothing here changes anything. */
import { useCallback, useState } from "react";
import { Search, TriangleAlert } from "lucide-react";
import { formatCedis, pesewas } from "../../../src/money.js";
import type { AdminApi } from "./api";
import { btn, card, primary, Problem, useLoad, when } from "./ui";

const money = (minor: number) => formatCedis(pesewas(minor));
const words = (s: string) => s.replace(/_/g, " ");

type Customer = { id: string; name: string; phoneMasked: string | null; language: string };
type Payment = {
  id: string;
  createdAt: string;
  updatedAt: string;
  status: string;
  kind: string;
  amount: number;
  fee: number | null;
  provider: string;
  recipient: string;
  providerReference: string | null;
  customer: Customer;
  needsAttention: boolean;
};
type PaymentDetail = Payment & {
  events: Array<{ from: string; to: string; event: string; at: string }>;
  providerUpdates: Array<{ status: string; channel: string; at: string }>;
  risk: { level: string; acknowledged: boolean } | null;
};

const th = "p-3 font-medium";
const td = "p-3";
const statusTone = (s: string) => (s === "successful" ? "text-success" : ["failed", "reversed", "disputed"].includes(s) ? "text-error" : ["unknown", "pending", "processing", "submitted"].includes(s) ? "text-warning" : "");

function Heading({ id, title, intro }: { id: string; title: string; intro: string }) {
  return (
    <>
      <h1 id={id} className="text-xl font-semibold">
        {title}
      </h1>
      <p className="mt-1 text-sm text-muted">{intro}</p>
    </>
  );
}

function PaymentTable({ items, onOpen }: { items: Payment[]; onOpen?: (id: string) => void }) {
  if (items.length === 0) return <p className="mt-3 text-sm text-muted">No payments to show.</p>;
  return (
    <div className="mt-3 overflow-x-auto rounded-2xl border border-line bg-surface">
      <table className="w-full text-left text-sm">
        <thead className="text-xs text-muted">
          <tr>
            <th className={th}>When</th>
            <th className={th}>Customer</th>
            <th className={th}>Kind</th>
            <th className={th}>To</th>
            <th className={th}>From</th>
            <th className={`${th} text-right`}>Amount</th>
            <th className={th}>Status</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {items.map((p) => (
            <tr key={p.id} className={p.needsAttention ? "bg-warning/[0.06]" : undefined}>
              <td className={`${td} whitespace-nowrap`}>
                {onOpen ? (
                  <button type="button" className="underline decoration-line underline-offset-2 hover:decoration-accent" onClick={() => onOpen(p.id)}>
                    {when(p.createdAt)}
                  </button>
                ) : (
                  when(p.createdAt)
                )}
              </td>
              <td className={td}>
                {p.customer.name} · {p.customer.phoneMasked ?? "—"}
              </td>
              <td className={td}>{p.kind}</td>
              <td className={td}>{p.recipient}</td>
              <td className={td}>{p.provider}</td>
              <td className={`${td} text-right tabular-nums`}>{money(p.amount)}</td>
              <td className={`${td} font-medium ${statusTone(p.status)}`}>
                {words(p.status)}
                {p.needsAttention && (
                  <span className="ml-1 inline-flex items-center gap-1 text-xs text-warning">
                    <TriangleAlert size={12} aria-hidden /> needs a look
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Payments({ api }: { api: AdminApi }) {
  const [attention, setAttention] = useState(false);
  const [kind, setKind] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(() => {
    const q = new URLSearchParams({ ...(attention ? { attention: "1" } : {}), ...(kind ? { kind } : {}) }).toString();
    return api.call<{ items: Payment[] }>("GET", `/admin/payments${q ? `?${q}` : ""}`);
  }, [api, attention, kind]);
  const { data, error } = useLoad(load);
  return (
    <section aria-labelledby="payments-title">
      <Heading id="payments-title" title="Payments" intro="Newest first. Customer numbers, recipients and provider references are masked. Read-only: payments can't be changed here." />
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={attention} onChange={(e) => setAttention(e.target.checked)} /> Only those that need a look (not final after 15 minutes, disputed or reversed)
        </label>
        <label className="flex items-center gap-2 text-sm">
          Kind
          <select value={kind} onChange={(e) => setKind(e.target.value)} className="min-h-10 rounded-xl border border-line bg-surface px-2">
            <option value="">All</option>
            {["transfer", "bank", "bill", "cash", "automatic"].map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </label>
      </div>
      <Problem text={error} />
      {data && <PaymentTable items={data.items} onOpen={setOpen} />}
      {open && <PaymentPanel key={open} api={api} id={open} onClose={() => setOpen(null)} />}
    </section>
  );
}

function PaymentPanel({ api, id, onClose }: { api: AdminApi; id: string; onClose: () => void }) {
  const load = useCallback(() => api.call<{ payment: PaymentDetail }>("GET", `/admin/payments/${id}`), [api, id]);
  const { data, error } = useLoad(load);
  const p = data?.payment;
  return (
    <article aria-labelledby="payment-title" className={`${card} mt-4`}>
      <div className="flex items-start justify-between gap-3">
        <h2 id="payment-title" className="text-base font-semibold">
          {p ? `${money(p.amount)} ${p.kind} · ${words(p.status)}` : "Payment"}
        </h2>
        <button type="button" className={btn} onClick={onClose}>
          Close
        </button>
      </div>
      <Problem text={error} />
      {p && (
        <div className="mt-3 grid grid-cols-2 gap-6 text-sm">
          <dl className="space-y-1">
            <div>
              <dt className="inline text-muted">Customer: </dt>
              <dd className="inline">
                {p.customer.name} · {p.customer.phoneMasked ?? "—"}
              </dd>
            </div>
            <div>
              <dt className="inline text-muted">To: </dt>
              <dd className="inline">{p.recipient}</dd>
            </div>
            <div>
              <dt className="inline text-muted">From: </dt>
              <dd className="inline">{p.provider}</dd>
            </div>
            <div>
              <dt className="inline text-muted">Fee: </dt>
              <dd className="inline">{p.fee === null ? "—" : money(p.fee)}</dd>
            </div>
            <div>
              <dt className="inline text-muted">Provider reference: </dt>
              <dd className="inline font-mono">{p.providerReference ?? "none"}</dd>
            </div>
            <div>
              <dt className="inline text-muted">Scam check: </dt>
              <dd className="inline">{p.risk ? `${p.risk.level}${p.risk.acknowledged ? ", customer ticked the warning" : ""}` : "not checked"}</dd>
            </div>
          </dl>
          <div>
            <h3 className="font-semibold">History</h3>
            <ol className="mt-1 space-y-0.5 text-muted">
              {p.events.map((e, i) => (
                <li key={i}>
                  {when(e.at)} · {words(e.to)} <span className="text-xs">({e.event})</span>
                </li>
              ))}
            </ol>
            <h3 className="mt-3 font-semibold">What the provider said</h3>
            <ol className="mt-1 space-y-0.5 text-muted">
              {p.providerUpdates.length === 0 && <li>Nothing yet.</li>}
              {p.providerUpdates.map((u, i) => (
                <li key={i}>
                  {when(u.at)} · {u.status} <span className="text-xs">({words(u.channel)})</span>
                </li>
              ))}
            </ol>
          </div>
        </div>
      )}
    </article>
  );
}

type Recon = {
  day: string;
  providers: Array<{ provider: string; successful: { count: number; amount: number; fees: number }; failed: number; open: number; other: number }>;
  issues: Array<{ transactionId: string; ours: string; theirs: string | null; problem: "status_differs" | "no_provider_reference" | "not_final" }>;
  agents: Array<{ agentId: string; at: string; status: string }>;
};
const PROBLEM: Record<Recon["issues"][number]["problem"], string> = {
  status_differs: "Our record and the provider's last update disagree",
  no_provider_reference: "Marked successful without a provider reference",
  not_final: "Still not final after 15 minutes",
};

export function Reconciliation({ api }: { api: AdminApi }) {
  const [day, setDay] = useState(() => new Date().toISOString().slice(0, 10));
  const load = useCallback(() => api.call<{ reconciliation: Recon }>("GET", `/admin/reconciliation?day=${day}`), [api, day]);
  const { data, error } = useLoad(load);
  const r = data?.reconciliation;
  return (
    <section aria-labelledby="recon-title">
      <Heading id="recon-title" title="Reconciliation" intro="Per provider for one day, and the payments that need checking against the provider's records. Agents' latest cash and float counts." />
      <label className="mt-4 flex items-center gap-2 text-sm">
        Day
        <input type="date" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} className="min-h-10 rounded-xl border border-line bg-surface px-2" />
      </label>
      <Problem text={error} />
      {r && (
        <>
          <div className="mt-4 overflow-x-auto rounded-2xl border border-line bg-surface">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-muted">
                <tr>
                  <th className={th}>Provider</th>
                  <th className={`${th} text-right`}>Successful</th>
                  <th className={`${th} text-right`}>Amount</th>
                  <th className={`${th} text-right`}>Fees</th>
                  <th className={`${th} text-right`}>Failed</th>
                  <th className={`${th} text-right`}>Not final</th>
                  <th className={`${th} text-right`}>Reversed or disputed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line tabular-nums">
                {r.providers.length === 0 && (
                  <tr>
                    <td className={td} colSpan={7}>
                      No payments that day.
                    </td>
                  </tr>
                )}
                {r.providers.map((p) => (
                  <tr key={p.provider}>
                    <td className={td}>{p.provider}</td>
                    <td className={`${td} text-right`}>{p.successful.count}</td>
                    <td className={`${td} text-right`}>{money(p.successful.amount)}</td>
                    <td className={`${td} text-right`}>{money(p.successful.fees)}</td>
                    <td className={`${td} text-right`}>{p.failed}</td>
                    <td className={`${td} text-right ${p.open ? "font-semibold text-warning" : ""}`}>{p.open}</td>
                    <td className={`${td} text-right`}>{p.other}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h2 className="mt-6 text-base font-semibold">To check with the provider ({r.issues.length})</h2>
          {r.issues.length === 0 ? (
            <p className="mt-1 text-sm text-muted">Nothing to check: our records match the providers' last updates.</p>
          ) : (
            <ul className="mt-2 space-y-2">
              {r.issues.map((i) => (
                <li key={i.transactionId} className={`${card} flex items-start gap-2 py-3 text-sm`}>
                  <TriangleAlert size={18} className="shrink-0 text-warning" aria-hidden />
                  <span>
                    <span className="font-semibold">{PROBLEM[i.problem]}.</span> Payment <span className="font-mono text-xs">{i.transactionId}</span>: ours {words(i.ours)}, provider {i.theirs ?? "no update"}.
                  </span>
                </li>
              ))}
            </ul>
          )}
          <h2 className="mt-6 text-base font-semibold">Agents' latest reconciliation</h2>
          <ul className="mt-1 text-sm">
            {r.agents.length === 0 && <li className="text-muted">No agent has reconciled yet.</li>}
            {r.agents.map((a) => (
              <li key={a.agentId} className={a.status === "balanced" ? "" : "font-medium text-warning"}>
                {a.agentId} · {when(a.at)} · {a.status}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

type CustomerSummary = Customer & { createdAt: string | null; accounts: number; openFlags: number; isAgent: boolean };
type CustomerDetail = CustomerSummary & {
  linkedAccounts: Array<{ provider: string; kind: string; name: string; number: string; status: string }>;
  devices: Array<{ label: string; lastSeenAt: string }>;
  rules: Record<string, number>;
  pause: { kind: string; endsAt: string | null } | null;
  recentPayments: Payment[];
};

export function Customers({ api }: { api: AdminApi }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<CustomerSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const search = async () => {
    const r = await api.call<{ items: CustomerSummary[] }>("GET", `/admin/customers?q=${encodeURIComponent(q)}`);
    if (!r.ok) return setError(r.message);
    setError(null);
    setResults(r.body.items);
    setOpen(r.body.items.length === 1 ? r.body.items[0]!.id : null);
  };
  return (
    <section aria-labelledby="customers-title">
      <Heading id="customers-title" title="Customers" intro="Look up one customer by phone number or customer ID, for example when they contact support. There is no list of everyone. Every lookup is recorded." />
      <form
        className="mt-4 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void search();
        }}
      >
        <label htmlFor="customer-q" className="sr-only">
          Phone number or customer ID
        </label>
        <input id="customer-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Phone number or customer ID" maxLength={60} className="min-h-11 w-80 rounded-xl border border-line bg-surface px-3" autoComplete="off" />
        <button type="submit" className={`${primary} flex items-center gap-2`} disabled={q.trim().length < 3}>
          <Search size={16} aria-hidden /> Find
        </button>
      </form>
      <Problem text={error} />
      {results && results.length === 0 && <p className="mt-3 text-sm text-muted">No customer with that number or ID.</p>}
      {results && results.length > 1 && (
        <ul className="mt-3 space-y-2">
          {results.map((c) => (
            <li key={c.id}>
              <button type="button" className={`${btn} w-full text-left`} onClick={() => setOpen(c.id)}>
                {c.name} · {c.phoneMasked}
              </button>
            </li>
          ))}
        </ul>
      )}
      {open && <CustomerPanel key={open} api={api} id={open} />}
    </section>
  );
}

function CustomerPanel({ api, id }: { api: AdminApi; id: string }) {
  const load = useCallback(() => api.call<{ customer: CustomerDetail }>("GET", `/admin/customers/${id}`), [api, id]);
  const { data, error } = useLoad(load);
  const c = data?.customer;
  if (!c) return <Problem text={error} />;
  return (
    <article aria-labelledby="customer-title" className={`${card} mt-4`}>
      <h2 id="customer-title" className="text-base font-semibold">
        {c.name} · {c.phoneMasked ?? "no number"}
      </h2>
      <p className="text-sm text-muted">
        Customer ID <span className="font-mono">{c.id}</span> · since {when(c.createdAt)} · {c.language === "tw" ? "Twi" : "English"}
        {c.isAgent ? " · also an agent" : ""}
      </p>
      {c.pause && (
        <p role="status" className="mt-2 rounded-xl border border-error/30 bg-error/5 p-2 text-sm text-error">
          Sending is paused ({c.pause.kind === "self" ? "by the customer" : "automatically"}) until {c.pause.endsAt ? when(c.pause.endsAt) : "they turn it back on"}.
        </p>
      )}
      <div className="mt-3 grid grid-cols-3 gap-6 text-sm">
        <div>
          <h3 className="font-semibold">Linked accounts</h3>
          <ul className="mt-1 space-y-0.5 text-muted">
            {c.linkedAccounts.map((a, i) => (
              <li key={i}>
                {a.name} · {a.number} · <span className={a.status === "connected" ? "" : "text-warning"}>{a.status}</span>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="font-semibold">Signed-in devices</h3>
          <ul className="mt-1 space-y-0.5 text-muted">
            {c.devices.length === 0 && <li>None right now.</li>}
            {c.devices.map((d, i) => (
              <li key={i}>
                {d.label} · last seen {when(d.lastSeenAt)}
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="font-semibold">Rules and reviews</h3>
          <p className="mt-1 text-muted">Rules: {Object.entries(c.rules).map(([s, n]) => `${n} ${s}`).join(", ") || "none"}</p>
          <p className="text-muted">Open reviews: {c.openFlags}</p>
        </div>
      </div>
      <h3 className="mt-4 text-sm font-semibold">Recent payments</h3>
      <PaymentTable items={c.recentPayments} />
      <p className="mt-3 text-xs text-muted">Staff can't make payments, change accounts or reset sign-in for a customer. The customer does that in the app, and approves payments on their provider's prompt.</p>
    </article>
  );
}

type Agent = {
  id: string;
  customer: Customer;
  cash: number;
  floats: Array<{ network: string; float: number; low: boolean }>;
  lastReconciliation: { at: string; status: string } | null;
  transactions: Record<string, number>;
};

export function Agents({ api }: { api: AdminApi }) {
  const load = useCallback(() => api.call<{ items: Agent[] }>("GET", "/admin/agents"), [api]);
  const { data, error } = useLoad(load);
  return (
    <section aria-labelledby="agents-title">
      <Heading id="agents-title" title="Agents" intro="Each agent's cash, float per network (low floats highlighted) and latest reconciliation. Agent verification comes with the partner (not chosen yet)." />
      <Problem text={error} />
      <ul className="mt-4 space-y-3">
        {data?.items.length === 0 && <li className="text-sm text-muted">No agents yet.</li>}
        {data?.items.map((a) => (
          <li key={a.id} className={card}>
            <p className="text-sm font-semibold">
              {a.customer.name} · {a.customer.phoneMasked ?? "—"} <span className="font-mono text-xs font-normal text-muted">{a.id}</span>
            </p>
            <p className="mt-1 text-sm">Cash in hand: {money(a.cash)}</p>
            <ul className="mt-1 flex flex-wrap gap-3 text-sm">
              {a.floats.map((f) => (
                <li key={f.network} className={f.low ? "font-semibold text-warning" : ""}>
                  {f.network.toUpperCase()} float {money(f.float)}
                  {f.low ? " (low)" : ""}
                </li>
              ))}
            </ul>
            <p className="mt-1 text-sm text-muted">
              Latest reconciliation: {a.lastReconciliation ? `${a.lastReconciliation.status}, ${when(a.lastReconciliation.at)}` : "none yet"} · transactions:{" "}
              {Object.entries(a.transactions).map(([s, n]) => `${n} ${s}`).join(", ") || "none"}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

type Automation = {
  rules: Record<string, number>;
  last7Days: { planned: number; plannedAmount: number; skipped: number; skippedByReason: Array<{ reason: string; count: number }> };
  failedTransfers: Array<{ executionId: string; customer: Customer; reason: string | null; paymentStatus: string | null; at: string }>;
  suspendedRules: Array<{ id: string; name: string; customer: Customer; mandateExpiresAt: string | null; since: string }>;
};

export function AutomationMonitor({ api }: { api: AdminApi }) {
  const load = useCallback(() => api.call<{ automation: Automation }>("GET", "/admin/automation"), [api]);
  const { data, error } = useLoad(load);
  const a = data?.automation;
  return (
    <section aria-labelledby="automation-title">
      <Heading id="automation-title" title="Automation" intro="Rules that move money between a customer's own accounts: how many run, what was skipped and why, and what failed. Last 7 days." />
      <Problem text={error} />
      {a && (
        <>
          <div className="mt-4 grid grid-cols-3 gap-4">
            <div className={card}>
              <p className="text-sm text-muted">Rules</p>
              <p className="mt-1 text-sm">{Object.entries(a.rules).map(([s, n]) => `${n} ${s}`).join(" · ") || "None yet"}</p>
            </div>
            <div className={card}>
              <p className="text-sm text-muted">Transfers planned</p>
              <p className="mt-1 text-3xl font-semibold tabular-nums">{a.last7Days.planned}</p>
              <p className="text-xs text-muted">{money(a.last7Days.plannedAmount)} in total</p>
            </div>
            <div className={card}>
              <p className="text-sm text-muted">Skipped</p>
              <p className="mt-1 text-3xl font-semibold tabular-nums">{a.last7Days.skipped}</p>
              <p className="text-xs text-muted">{a.last7Days.skippedByReason.map((r) => `${words(r.reason)}: ${r.count}`).join(" · ") || "—"}</p>
            </div>
          </div>
          <h2 className="mt-6 text-base font-semibold">Failed automatic transfers ({a.failedTransfers.length})</h2>
          <ul className="mt-1 text-sm">
            {a.failedTransfers.length === 0 && <li className="text-muted">None.</li>}
            {a.failedTransfers.map((f) => (
              <li key={f.executionId}>
                {when(f.at)} · {f.customer.name} · {f.customer.phoneMasked} · {f.reason ? words(f.reason) : `payment ${f.paymentStatus}`}
              </li>
            ))}
          </ul>
          <h2 className="mt-6 text-base font-semibold">Suspended rules ({a.suspendedRules.length})</h2>
          <ul className="mt-1 text-sm">
            {a.suspendedRules.length === 0 && <li className="text-muted">None.</li>}
            {a.suspendedRules.map((r) => (
              <li key={r.id}>
                “{r.name}” · {r.customer.name} · {r.customer.phoneMasked} · since {when(r.since)}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
