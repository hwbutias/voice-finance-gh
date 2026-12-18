import { Bell, Eye, EyeOff, UserRound } from "lucide-react";
import { partOfDay, type Language, type Strings } from "../i18n";
import { ICON } from "./icon";

type Props = {
  name: string;
  t: Strings;
  language: Language;
  onLanguageChange: (language: Language) => void;
  hidden: boolean;
  onToggleHidden: () => void;
  unread: number;
  onOpenNotifications?: () => void;
  now: Date;
};

const iconButton =
  "grid size-12 place-items-center rounded-full text-ink hover:bg-line/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

export function Header({ name, t, language, onLanguageChange, hidden, onToggleHidden, unread, onOpenNotifications, now }: Props) {
  return (
    <header className="flex items-center gap-3 px-5 pt-4 pb-2">
      <div
        className="grid size-11 shrink-0 place-items-center rounded-full bg-brand text-sm font-semibold text-hero-text"
        aria-hidden="true"
      >
        {name ? name.slice(0, 1) : <UserRound {...ICON} size={20} />}
      </div>
      <div className="min-w-0 flex-1">
        {name ? (
          <>
            <p className="truncate text-sm text-muted">{t.greeting[partOfDay(now)]},</p>
            <h1 className="truncate text-lg font-semibold tracking-[-0.02em]">{name}</h1>
          </>
        ) : (
          <h1 className="text-base leading-tight font-semibold tracking-[-0.02em]">{t.greeting[partOfDay(now)]}</h1>
        )}
      </div>

      <div role="group" aria-label={t.language} className="flex rounded-full border border-line bg-surface p-0.5 text-xs font-semibold">
        {(["en", "tw"] as const).map((code) => (
          <button
            key={code}
            type="button"
            aria-pressed={language === code}
            onClick={() => onLanguageChange(code)}
            className={`min-h-9 rounded-full px-2.5 ${
              language === code ? "bg-glow-blue text-white shadow-[0_0_14px_rgba(23,107,255,0.55)]" : "text-muted hover:text-ink"
            }`}
          >
            {code === "en" ? "EN" : "TWI"}
          </button>
        ))}
      </div>

      <div className="-mr-2 flex">
        <button
          type="button"
          className={iconButton}
          onClick={onToggleHidden}
          aria-pressed={hidden}
          aria-label={hidden ? t.showBalance : t.hideBalance}
        >
          {hidden ? <EyeOff {...ICON} size={22} /> : <Eye {...ICON} size={22} />}
        </button>
        <button type="button" onClick={onOpenNotifications} className={`${iconButton} relative`} aria-label={`${t.notifications}, ${unread} ${t.unread}`}>
          <Bell {...ICON} size={22} />
          {unread > 0 && (
            <span className="absolute top-2.5 right-2.5 grid min-w-4 place-items-center rounded-full bg-error px-1 text-[0.625rem] font-semibold text-white">
              {unread}
            </span>
          )}
        </button>
      </div>
    </header>
  );
}
