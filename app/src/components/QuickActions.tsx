import { ArrowDownLeft, ArrowUpRight, Banknote, ReceiptText } from "lucide-react";
import type { Strings } from "../i18n";
import { ICON } from "./icon";

export function QuickActions({ t }: { t: Strings }) {
  const actions = [
    { label: t.send, Icon: ArrowUpRight },
    { label: t.request, Icon: ArrowDownLeft },
    { label: t.withdraw, Icon: Banknote },
    { label: t.payBills, Icon: ReceiptText },
  ];
  return (
    <section className="mt-6 px-5" aria-labelledby="actions-heading">
      <h2 id="actions-heading" className="sr-only">
        {t.quickActions}
      </h2>
      <ul className="grid grid-cols-4 gap-3">
        {actions.map(({ label, Icon }) => (
          <li key={label}>
            <button
              type="button"
              className="flex min-h-[84px] w-full flex-col items-center justify-center gap-2 rounded-2xl border border-line bg-surface text-sm font-medium hover:border-accent focus-visible:outline-2 focus-visible:outline-accent"
            >
              <span className="grid size-10 place-items-center rounded-full bg-accent text-[#171C46]">
                <Icon {...ICON} size={20} />
              </span>
              <span className="text-[13px] leading-tight">{label}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
