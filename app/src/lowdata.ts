/**
 * Phase 5 low-data operation (PRD §22.1, §44 "weak connectivity → low-data mode";
 * Conv. PRD ACCESS). A "Save data" setting, kept on this device, that makes the app
 * fetch less:
 *
 * - no downloaded font: the phone's own font is used, so the Inter files are never fetched;
 * - notifications are checked every five minutes instead of every ten seconds;
 * - balances and payment history are reused for a few minutes instead of fetched again
 *   on every visit, with a button to refresh them now.
 *
 * It changes what is fetched, never what is checked: a payment still gets the registered
 * name, the fee and the provider's prompt fresh, every time.
 */

type Storage = Pick<globalThis.Storage, "getItem" | "setItem">;
const store = (): Storage | null => (typeof localStorage === "undefined" ? null : localStorage);

/** The browser's "Save data" signal (Chrome on Android sets it with Lite mode / Data Saver). */
export function browserSavesData(nav: unknown = typeof navigator === "undefined" ? undefined : navigator): boolean {
  const connection = (nav as { connection?: { saveData?: boolean } } | undefined)?.connection;
  return connection?.saveData === true;
}

/** The person's own choice wins; with none made, follow the browser's "Save data" signal. */
export function loadLowData(storage: Storage | null = store(), browserHint = browserSavesData()): boolean {
  const value = storage?.getItem("lowData");
  if (value === "on") return true;
  if (value === "off") return false;
  return browserHint;
}

export function saveLowData(on: boolean, storage: Storage | null = store()): void {
  storage?.setItem("lowData", on ? "on" : "off");
}

/** Mark the page, so the stylesheet uses the phone's own font (no font download). */
export function applyLowData(on: boolean, root: { dataset: Record<string, string | undefined> } | null = typeof document === "undefined" ? null : document.documentElement): void {
  if (!root) return;
  if (on) root.dataset.lowData = "on";
  else delete root.dataset.lowData;
}

/** How often to check for new notifications while the app is open. */
export const NOTICE_CHECK_MS = { normal: 10_000, low: 5 * 60_000 } as const;
/** How long balances and history are reused in low-data mode. */
export const REUSE_MS = 3 * 60_000;

/**
 * Reuse the last answer of `load` for `maxAgeMs` while `active()` says so.
 * Failures are never kept. `refresh` always fetches.
 */
export function reuseFor<T>(load: () => Promise<T>, maxAgeMs: number, active: () => boolean, now: () => number = Date.now) {
  let last: { at: number; value: T } | null = null;
  let inFlight: Promise<T> | null = null;
  const fetchNow = (): Promise<T> => {
    inFlight ??= load().then(
      (value) => {
        last = { at: now(), value };
        inFlight = null;
        return value;
      },
      (error: unknown) => {
        inFlight = null;
        throw error;
      },
    );
    return inFlight;
  };
  return {
    load(): Promise<T> {
      if (active() && last && now() - last.at < maxAgeMs) return Promise.resolve(last.value);
      return fetchNow();
    },
    refresh: fetchNow,
    /** Forget the kept answer (after a payment, or when the data source changes). */
    forget(): void {
      last = null;
    },
    /** When the kept answer was fetched, if there is one. */
    fetchedAt(): number | null {
      return last?.at ?? null;
    },
  };
}
