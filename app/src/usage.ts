/**
 * Decision 11: free during the pilot, counting which feature areas people use (counts only,
 * never amounts, names or words). Must match FEATURE_AREAS on the server (src/db/feature-use.ts).
 */

export type FeatureArea = "home" | "activity" | "automation" | "bills" | "insights" | "cash" | "scan" | "agent" | "business" | "assistant" | "voice_twi";

export type Screen = {
  mode: "personal" | "agent" | "business";
  tab: "home" | "activity" | "automation" | "profile";
  voice: boolean;
  language: "en" | "tw";
  bills: boolean;
  insights: boolean;
  cash: boolean;
  scan: boolean;
};

/** The areas the screen on show counts toward (none for Profile and settings). */
export function featureAreas(s: Screen): FeatureArea[] {
  if (s.voice) return s.language === "tw" ? ["assistant", "voice_twi"] : ["assistant"];
  if (s.mode === "agent") return ["agent"];
  if (s.mode === "business") return ["business"];
  if (s.bills) return ["bills"];
  if (s.insights) return ["insights"];
  if (s.cash) return ["cash"];
  if (s.scan) return ["scan"];
  if (s.tab === "profile") return [];
  return [s.tab];
}
