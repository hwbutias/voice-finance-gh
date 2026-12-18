import { useSyncExternalStore } from "react";
import { FilePlus2, TriangleAlert } from "lucide-react";
import { invoiceLabel, invoiceState, outstandingByCustomer } from "../../../../src/business-invoices.js";
import { add, formatCedis, ZERO } from "../../../../src/money.js";
import type { BusinessBackend } from "../../business/store";
import { dayLabel } from "../../business/messages";
import type { Strings } from "../../i18n";
import { ICON } from "../icon";
import { Money } from "../Money";

const STATUS_STYLE = {
  unpaid: "bg-warning/[0.08] text-warning",
  part_paid: "bg-warning/[0.08] text-warning",
  paid: "bg-success/10 text-success",
  cancelled: "bg-line text-muted",
} as const;

type Props = { store: BusinessBackend; t: Strings; onNew: () => void; onOpen: (invoiceId: string) => void };

export function InvoicesTab({ store, t, onNew, onOpen }: Props) {
  const { invoices, entries, customers } = useSyncExternalStore(store.subscribe, store.getState);
  const g = t.business.inv;
  const now = new Date();
  const balances = outstandingByCustomer(invoices, entries, now);
  const owed = balances.reduce((sum, b) => add(sum, b.outstanding), ZERO);
  const overdueCount = invoices.filter((i) => invoiceState(i, entries, now).overdue).length;
  const nameOf = (id: string) => customers.find((c) => c.id === id)?.name ?? "—";

  return (
    <>
      <section aria-label={g.owed} className="mx-5 mt-4 rounded-2xl glass p-4">
        <p className="text-sm font-medium">{g.owed}</p>
        <Money amount={owed} className="text-2xl font-semibold" />
        {owed === 0 && <p className="text-sm text-muted">{g.noneOwed}</p>}
        {overdueCount > 0 && (
          <p className="mt-1 flex items-center gap-1.5 text-sm font-medium text-error">
            <TriangleAlert {...ICON} size={16} />
            {g.overdueCount(overdueCount)}
          </p>
        )}
        {balances.length > 0 && (
          <ul aria-label={g.byCustomer} className="mt-3 space-y-1.5 border-t border-line pt-3 text-sm">
            {balances.map((b) => (
              <li key={b.customerId} className="flex justify-between gap-2">
                <span className="min-w-0 truncate">{nameOf(b.customerId)}</span>
                <span className="money shrink-0 text-right">
                  {formatCedis(b.outstanding)}
                  {b.overdue > 0 && <span className="block text-xs text-error">{g.overduePart(formatCedis(b.overdue))}</span>}
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-xs text-muted">{g.notIncome}</p>
      </section>

      <div className="mt-4 px-5">
        <button type="button" onClick={onNew} className="flex min-h-16 w-full items-center gap-3 rounded-2xl bg-brand px-4 text-left text-white dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]">
          <FilePlus2 {...ICON} size={22} />
          <span>
            <span className="block font-semibold">{g.newInvoice}</span>
            <span className="block text-xs opacity-80">{g.newInvoiceHint}</span>
          </span>
        </button>
      </div>

      <h2 className="mt-5 px-5 text-lg font-semibold">{g.invoices}</h2>
      {invoices.length === 0 ? (
        <p className="mt-2 px-5 text-sm text-muted">{g.none}</p>
      ) : (
        <ul className="mx-5 mt-2 divide-y divide-line rounded-2xl glass">
          {invoices.map((invoice) => {
            const st = invoiceState(invoice, entries, now);
            return (
              <li key={invoice.id}>
                <button type="button" onClick={() => onOpen(invoice.id)} className="flex w-full items-start gap-3 px-4 py-3 text-left">
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">
                      {invoiceLabel(invoice.number)} · {nameOf(invoice.customerId)}
                    </span>
                    <span className={`block text-sm ${st.overdue ? "font-medium text-error" : "text-muted"}`}>
                      {st.overdue ? `${g.overdue} · ` : ""}
                      {g.due(dayLabel(invoice.dueOn))}
                      {st.status === "part_paid" ? ` · ${g.outstanding} ${formatCedis(st.outstanding)}` : ""}
                    </span>
                  </span>
                  <span className="text-right">
                    <Money amount={invoice.total} className={`font-semibold ${st.status === "cancelled" ? "line-through" : ""}`} />
                    <span className={`mt-1 block rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[st.status]}`}>{g.status[st.status]}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
