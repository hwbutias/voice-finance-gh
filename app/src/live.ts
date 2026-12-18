/**
 * Real mode (docs/REAL-MODE.md): the app built with VITE_LIVE=1 (npm run build:live) talks only to
 * the real-mode server. No in-browser demo, no demo labels, no stand-in buttons, no sample data.
 */
export const LIVE: boolean = import.meta.env.VITE_LIVE === "1";

/** Features that still run on sample data and are switched off in real mode. */
export const NOT_LIVE_YET = ["bills", "cash", "scan"] as const;
export type NotLiveYet = (typeof NOT_LIVE_YET)[number];
export const availableLive = (feature: string, live: boolean = LIVE) => !live || !(NOT_LIVE_YET as readonly string[]).includes(feature);
