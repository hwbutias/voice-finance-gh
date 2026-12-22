import { House, ListOrdered, MessageCircle, Mic, UserRound, Wallet, Workflow } from "lucide-react";
import type { Strings } from "../i18n";
import { ICON } from "./icon";

export type Tab = "home" | "activity" | "voice" | "automation" | "profile" | "money";

/** In simplified mode the Automation tab is left out (it's still in the app; switch modes in Profile). */
export function BottomNav({ active, t, onVoice, onTab, simple = false, noRules = false, chatHome = false }: { active: Tab; t: Strings; onVoice: () => void; onTab?: (tab: Tab) => void; simple?: boolean; /** Real mode: smart rules aren't available yet. */ noRules?: boolean; /** The conversation is home; the money overview gets its own tab. */ chatHome?: boolean }) {
  const side = (tab: Exclude<Tab, "voice">, Icon: typeof House, label: string = t.nav[tab]) => (
    <button
      type="button"
      onClick={() => onTab?.(tab)}
      aria-current={active === tab ? "page" : undefined}
      className={`flex min-h-14 flex-1 flex-col items-center justify-center gap-1 text-[0.6875rem] font-medium ${
        active === tab ? "text-ink [&>svg]:text-ink after:mt-0.5 after:h-0.5 after:w-6 after:rounded-full after:bg-accent" : "text-muted hover:text-ink"
      }`}
    >
      <Icon {...ICON} size={22} />
      {label}
    </button>
  );

  return (
    <nav aria-label="Main" className="sticky bottom-0 z-10 mx-3 mb-2 rounded-3xl border border-line bg-surface px-2 pb-[max(env(safe-area-inset-bottom),4px)] shadow-[0_-2px_12px_rgba(23,28,70,0.06)]">
      <div className="flex items-end">
        {chatHome ? side("home", MessageCircle, t.nav.chat) : side("home", House)}
        {side("activity", ListOrdered)}
        <div className="flex flex-1 justify-center">
          {/* The companion orb opens the assistant from every screen. */}
          <button
            type="button"
            onClick={onVoice}
            aria-label={t.nav.voice}
            className="companion -mt-7 grid size-16 place-items-center rounded-full text-accent ring-4 ring-canvas focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
          >
            <Mic {...ICON} size={28} strokeWidth={2} />
          </button>
        </div>
        {chatHome ? side("money", Wallet) : !simple && !noRules && side("automation", Workflow)}
        {side("profile", UserRound)}
      </div>
    </nav>
  );
}
