import { House, ListOrdered, Mic, UserRound, Workflow } from "lucide-react";
import type { Strings } from "../i18n";
import { ICON } from "./icon";

export type Tab = "home" | "activity" | "voice" | "automation" | "profile";

/** In simplified mode the Automation tab is left out (it's still in the app; switch modes in Profile). */
export function BottomNav({ active, t, onVoice, onTab, simple = false, noRules = false }: { active: Tab; t: Strings; onVoice: () => void; onTab?: (tab: Tab) => void; simple?: boolean; /** Real mode: smart rules aren't available yet. */ noRules?: boolean }) {
  const side = (tab: Exclude<Tab, "voice">, Icon: typeof House) => (
    <button
      type="button"
      onClick={() => onTab?.(tab)}
      aria-current={active === tab ? "page" : undefined}
      className={`flex min-h-14 flex-1 flex-col items-center justify-center gap-1 text-[0.6875rem] font-medium ${
        active === tab ? "text-ink" : "text-muted hover:text-ink"
      }`}
    >
      <Icon {...ICON} size={22} />
      {t.nav[tab]}
    </button>
  );

  return (
    <nav aria-label="Main" className="sticky bottom-0 z-10 border-t border-line bg-surface/95 px-2 pb-[max(env(safe-area-inset-bottom),8px)] backdrop-blur">
      <div className="flex items-end">
        {side("home", House)}
        {side("activity", ListOrdered)}
        <div className="flex flex-1 justify-center">
          {/* Mint button with an Indigo icon: mint never carries white. */}
          <button
            type="button"
            onClick={onVoice}
            aria-label={t.nav.voice}
            className="-mt-7 grid size-16 place-items-center rounded-full bg-accent text-[#171C46] shadow-[0_8px_20px_-6px_rgba(52,214,160,0.7)] ring-4 ring-surface focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
          >
            <Mic {...ICON} size={28} strokeWidth={2} />
          </button>
        </div>
        {!simple && !noRules && side("automation", Workflow)}
        {side("profile", UserRound)}
      </div>
    </nav>
  );
}
