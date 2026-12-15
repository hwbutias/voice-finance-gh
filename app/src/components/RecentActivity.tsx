import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Lightbulb, Phone } from "lucide-react";
import type { ActivityItem } from "../demo";
import { formatTime, type Strings } from "../i18n";
import { ICON } from "./icon";
import { Money } from "./Money";
import { StatusPill } from "./StatusPill";

const KIND_ICON = {
  sent: ArrowUpRight,
  received: ArrowDownLeft,
  transfer: ArrowLeftRight,
  bill: Lightbulb,
  airtime: Phone,
} as const;

function dayLabel(iso: string): string {
  return new Intl.DateTimeFormat("en-GH", { day: "numeric", month: "short", timeZone: "Africa/Accra" }).format(new Date(iso));
}

export function RecentActivity({ items, hidden, t }: { items: readonly ActivityItem[]; hidden: boolean; t: Strings }) {
  return (
    <section className="mt-6 px-5 pb-6" aria-labelledby="activity-heading">
      <div className="flex items-center justify-between">
        <h2 id="activity-heading" className="text-lg font-semibold">
          {t.recentActivity}
        </h2>
        <button type="button" className="min-h-9 px-1 text-sm font-medium text-muted hover:text-ink">
          {t.seeAll}
        </button>
      </div>
      <ul className="mt-3 divide-y divide-line rounded-2xl border border-line bg-surface">
        {items.map((item) => {
          const Icon = KIND_ICON[item.kind];
          return (
            <li key={item.id} className="flex items-center gap-3 px-4 py-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-canvas text-ink">
                <Icon {...ICON} size={18} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="line-clamp-2 font-medium leading-snug">{item.title}</p>
                <p className="text-xs text-muted">{item.subtitle}</p>
                <p className="money text-xs text-muted">
                  {dayLabel(item.at)}, {formatTime(item.at)}
                </p>
              </div>
              <div className="flex flex-col items-end gap-1">
                <Money
                  amount={item.amount}
                  hidden={hidden}
                  signed
                  className={`font-semibold ${item.amount > 0 ? "text-success" : ""}`}
                />
                <StatusPill status={item.status} t={t} />
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
