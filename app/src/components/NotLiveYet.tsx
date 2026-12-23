import { ArrowLeft, Clock } from "lucide-react";
import type { Strings } from "../i18n";
import { ICON } from "./icon";

/** Real mode: a feature that still needs a partner. Says so plainly; shows nothing made up. */
export function NotLiveYet({ t, feature, onBack }: { t: Strings; feature: "bills" | "cash" | "scan" | "agent"; onBack: () => void }) {
  const n = t.notLiveYet;
  return (
    <div className="flex h-full flex-col bg-canvas" data-testid="not-live-yet">
      <header className="flex items-center gap-2 px-3 pt-4 pb-2">
        <button type="button" onClick={onBack} aria-label={n.back} className="flex size-11 items-center justify-center rounded-full text-ink">
          <ArrowLeft {...ICON} size={22} />
        </button>
      </header>
      <div className="flex flex-1 flex-col items-center px-8 pt-16 text-center">
        <div className="flex size-14 items-center justify-center rounded-2xl bg-surface text-ink">
          <Clock {...ICON} size={26} aria-hidden="true" />
        </div>
        <h1 className="mt-5 text-[1.75rem] font-semibold">{n.title}</h1>
        <p className="mt-2 text-muted">{n[feature]}</p>
      </div>
    </div>
  );
}
