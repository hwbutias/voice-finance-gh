import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import { BottomNav } from "./components/BottomNav";
import { HomeScreen } from "./components/HomeScreen";
import { ICON } from "./components/icon";
import { STRINGS, type Language } from "./i18n";

type Theme = "light" | "dark";

function stored<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  const value = typeof localStorage !== "undefined" ? localStorage.getItem(key) : null;
  return allowed.includes(value as T) ? (value as T) : fallback;
}

/** Query-string overrides make screenshots reproducible: ?theme=dark&lang=tw */
function fromQuery<T extends string>(key: string, allowed: readonly T[]): T | null {
  const value = new URLSearchParams(window.location.search).get(key);
  return allowed.includes(value as T) ? (value as T) : null;
}

export function App() {
  const [theme, setTheme] = useState<Theme>(
    () => fromQuery("theme", ["light", "dark"] as const) ?? stored("theme", ["light", "dark"] as const, "light"),
  );
  const [language, setLanguage] = useState<Language>(
    () => fromQuery("lang", ["en", "tw"] as const) ?? stored("lang", ["en", "tw"] as const, "en"),
  );
  const t = STRINGS[language];

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    localStorage.setItem("theme", theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang = language === "tw" ? "tw" : "en";
    localStorage.setItem("lang", language);
  }, [language]);

  return (
    <div className="flex h-full flex-col items-center sm:h-auto sm:min-h-full sm:py-6">
      {/* Prototype controls: outside the "phone", not part of the product. */}
      <div className="flex w-full max-w-[390px] items-center justify-between px-4 py-2 text-xs text-muted sm:px-0">
        <span>Prototype · simulated data only</span>
        <button
          type="button"
          onClick={() => setTheme(theme === "light" ? "dark" : "light")}
          className="flex min-h-9 items-center gap-1.5 rounded-full border border-line bg-surface px-3 font-medium text-ink"
        >
          {theme === "light" ? <Moon {...ICON} size={14} /> : <Sun {...ICON} size={14} />}
          {theme === "light" ? "Dark mode" : "Light mode"}
        </button>
      </div>

      <div className="relative flex min-h-0 w-full max-w-[390px] flex-1 flex-col overflow-hidden bg-canvas sm:h-[844px] sm:flex-none sm:rounded-[44px] sm:border sm:border-line sm:shadow-2xl">
        <main className="flex-1 overflow-y-auto">
          <HomeScreen t={t} language={language} onLanguageChange={setLanguage} now={new Date()} />
        </main>
        <BottomNav active="home" t={t} />
      </div>
    </div>
  );
}
