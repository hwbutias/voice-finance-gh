import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, ChevronRight, Lightbulb, Phone } from "lucide-react";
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

type Props = {
  items: readonly ActivityItem[];
  hidden: boolean;
  t: Strings;
  /** Rows with details to open (for now: the delayed transfer). */
  openable?: readonly string[];
  onOpen?: (id: string) => void;
  onSeeAll?: () => void;
};

export function RecentActivity({ items, hidden, t, openable = [], onOpen, onSeeAll }: Props) {
  return (
    <section className="mt-6 px-5 pb-6" aria-labelledby="activity-heading">
      <div className="flex items-center justify-between">
        <h2 id="activity-heading" className="text-lg font-semibold">
          {t.recentActivity}
        </h2>
        <button type="button" onClick={onSeeAll} className="min-h-11 px-1 text-sm font-medium text-muted hover:text-ink">
          {t.seeAll}
        </button>
      </div>
      <ActivityRows items={items} hidden={hidden} t={t} openable={openable} {...(onOpen ? { onOpen } : {})} />
    </section>
  );
}

/** The rows themselves, shared by Home and the Activity tab. */
export function ActivityRows({ items, hidden, t, openable = [], onOpen }: Omit<Props, "onSeeAll">) {
  if (items.length === 0) return <p className="mt-3 rounded-2xl border border-line bg-surface p-4 text-sm text-muted">{t.activity.empty}</p>;
  return (
      <ul className="mt-3 divide-y divide-line rounded-2xl border border-line bg-surface">
        {items.map((item) => {
          const Icon = KIND_ICON[item.kind];
          const canOpen = openable.includes(item.id) && onOpen;
          const Row = canOpen ? "button" : "div";
          return (
            <li key={item.id}>
              <Row
                {...(canOpen ? { type: "button" as const, onClick: () => onOpen(item.id) } : {})}
                className={`flex w-full items-center gap-3 px-4 py-3 text-left ${canOpen ? "hover:bg-canvas focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent" : ""}`}
              >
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
              {canOpen && <ChevronRight {...ICON} size={18} className="-mr-1 shrink-0 text-muted" />}
              </Row>
            </li>
          );
        })}
      </ul>
  );
}
