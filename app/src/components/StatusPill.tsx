import { CircleCheck, CircleSlash, CircleX, Clock } from "lucide-react";
import type { Strings } from "../i18n";
import { ICON } from "./icon";

type Status = "successful" | "pending" | "failed" | "cancelled";

const STYLE: Record<Status, { className: string; Icon: typeof CircleCheck }> = {
  successful: { className: "text-success bg-success/10", Icon: CircleCheck },
  // Lighter tint for amber: at 10% the light-mode text is 4.38:1, below AA.
  pending: { className: "text-warning bg-warning/[0.06]", Icon: Clock },
  failed: { className: "text-error bg-error/10", Icon: CircleX },
  cancelled: { className: "text-muted bg-ink/5", Icon: CircleSlash },
};

/** Status is always shown as colour + icon + word, never colour alone. */
export function StatusPill({ status, t }: { status: Status; t: Strings }) {
  const { className, Icon } = STYLE[status];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${className}`}>
      <Icon {...ICON} size={12} />
      {t[status]}
    </span>
  );
}
