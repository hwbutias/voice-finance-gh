import { ArrowDownLeft, ArrowUpRight, Banknote, ReceiptText } from "lucide-react";
import type { Strings } from "../i18n";
import { ICON } from "./icon";

export function QuickActions({ t, onPayBills, onWithdraw }: { t: Strings; onPayBills?: () => void; onWithdraw?: () => void }) {
  const actions = [
    { label: t.send, Icon: ArrowUpRight, onClick: undefined },
    { label: t.request, Icon: ArrowDownLeft, onClick: undefined },
    { label: t.withdraw, Icon: Banknote, onClick: onWithdraw },
    { label: t.payBills, Icon: ReceiptText, onClick: onPayBills },
  ];
  return (
    <section className="mt-6 px-5" aria-labelledby="actions-heading">
      <h2 id="actions-heading" className="sr-only">
        {t.quickActions}
      </h2>
      <ul className="grid grid-cols-4 gap-3">
        {actions.map(({ label, Icon, onClick }) => (
          <li key={label}>
            <button
              type="button"
              onClick={onClick}
              className="flex min-h-[84px] w-full flex-col items-center justify-center gap-2 rounded-2xl border border-line bg-surface text-sm font-medium hover:border-accent focus-visible:outline-2 focus-visible:outline-accent"
            >
              <span className="grid size-10 place-items-center rounded-full bg-accent text-[#171C46]">
                <Icon {...ICON} size={20} />
              </span>
              <span className="text-[0.8125rem] leading-tight">{label}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
