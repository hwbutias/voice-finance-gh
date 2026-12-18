import { House, ListOrdered, Mic, UserRound, Workflow } from "lucide-react";
import type { Strings } from "../i18n";
import { ICON } from "./icon";
import { OrbSphere } from "./voice/Orb";

export type Tab = "home" | "activity" | "voice" | "automation" | "profile";

/** In simplified mode the Automation tab is left out (it's still in the app; switch modes in Profile). */
export function BottomNav({ active, t, onVoice, onTab, simple = false, noRules = false }: { active: Tab; t: Strings; onVoice: () => void; onTab?: (tab: Tab) => void; simple?: boolean; /** Real mode: smart rules aren't available yet. */ noRules?: boolean }) {
  const side = (tab: Exclude<Tab, "voice">, Icon: typeof House) => (
    <button
      type="button"
      onClick={() => onTab?.(tab)}
      aria-current={active === tab ? "page" : undefined}
      className={`group flex min-h-14 flex-1 flex-col items-center justify-center gap-1 text-[0.6875rem] font-medium ${
        active === tab ? "text-ink" : "text-muted hover:text-ink"
      }`}
    >
      <span
        className={`grid h-8 w-12 place-items-center rounded-xl transition-colors ${
          active === tab ? "border border-blue/50 bg-blue/15 text-blue shadow-[0_0_16px_rgba(23,107,255,0.45)] dark:border-accent/50 dark:text-accent" : ""
        }`}
      >
        <Icon {...ICON} size={22} />
      </span>
      {t.nav[tab]}
    </button>
  );

  return (
    <nav aria-label="Main" className="sticky bottom-0 z-10 px-3 pt-1 pb-[max(env(safe-area-inset-bottom),10px)]">
      <div className="flex items-end rounded-[22px] border border-line bg-surface/85 px-1 shadow-[0_8px_30px_-10px_rgba(3,5,15,0.6)] backdrop-blur-md">
        {side("home", House)}
        {side("activity", ListOrdered)}
        <div className="flex flex-1 justify-center">
          {/* The assistant: the glowing orb, raised above the bar. */}
          <button
            type="button"
            onClick={onVoice}
            aria-label={t.nav.voice}
            className="relative -mt-7 grid size-16 place-items-center rounded-full text-white ring-4 ring-canvas focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
          >
            <OrbSphere phase="ready" size={64} className="absolute inset-0 [animation:none]" />
            <Mic {...ICON} size={28} strokeWidth={2} className="relative drop-shadow-[0_1px_6px_rgba(7,11,34,0.6)]" />
          </button>
        </div>
        {!simple && !noRules && side("automation", Workflow)}
        {side("profile", UserRound)}
      </div>
    </nav>
  );
}
