import { Check, CircleQuestionMark, Lock, Mic, ShieldCheck, TriangleAlert } from "lucide-react";
import type { Phase } from "../../voice/session";
import type { Strings } from "../../i18n";
import { ICON } from "../icon";

/**
 * One look per assistant state (the approved "orb states" board). Ready, listening, processing
 * and speaking use the companion sphere and its rings; the other states change the sphere's own
 * colour. Colour is never the only signal: the caption, icon or card always says it too.
 */
export const ORB_LOOK: Record<Phase, { core: [string, string, string]; glow: string; motion: "" | "breathe" | "spin" | "pulse" | "wave" }> = {
  ready: { core: ["#6af2c8", "#22b893", "#1b2a86"], glow: "38,198,166", motion: "breathe" },
  listening: { core: ["#7ee8c4", "#34d6a0", "#13906a"], glow: "52,214,160", motion: "spin" },
  processing: { core: ["#8a92d6", "#4a52a8", "#2b3275"], glow: "74,82,168", motion: "pulse" },
  speaking: { core: ["#5ee0b4", "#2fb68a", "#171c46"], glow: "47,182,138", motion: "wave" },
  clarification: { core: ["#ffe6a8", "#f5b73b", "#8a5a00"], glow: "245,183,59", motion: "" },
  prepared: { core: ["#7ee8c4", "#34d6a0", "#171c46"], glow: "52,200,150", motion: "" },
  authentication: { core: ["#c9d4ff", "#5a6cff", "#24307a"], glow: "90,108,255", motion: "" },
  success: { core: ["#c2f7e4", "#34d6a0", "#0b7a58"], glow: "11,122,88", motion: "" },
  failure: { core: ["#ffc7d0", "#ff5c7a", "#8a1630"], glow: "255,92,122", motion: "" },
};
/** States with a colour of their own (the rest use the companion sphere). */
const OWN_COLOUR: readonly Phase[] = ["clarification", "prepared", "authentication", "success", "failure"];
const sphere = ([a, b, c]: [string, string, string]) => `radial-gradient(circle at 34% 28%, ${a} 0%, ${b} 55%, ${c} 100%)`;
const halo = (rgb: string, k = 1) => `0 0 0 ${6 * k}px rgba(${rgb},0.16), 0 0 ${28 * k}px -2px rgba(${rgb},0.55)`;
const ICONS: Partial<Record<Phase, typeof Mic>> = { clarification: CircleQuestionMark, prepared: ShieldCheck, authentication: Lock, success: Check, failure: TriangleAlert };

function Wave({ tone }: { tone: "listen" | "speak" }) {
  const heights = [10, 18, 28, 36, 28, 18, 10, 18, 28];
  return (
    <div className="flex h-10 items-center gap-1" aria-hidden="true">
      {heights.map((h, i) => (
        <span
          key={i}
          className={`wave-bar w-1.5 rounded-full ${tone === "listen" ? "bg-accent" : i % 2 ? "bg-accent" : "bg-brand dark:bg-hero-muted"}`}
          style={{ height: h, animationDelay: `${i * 0.09}s` }}
        />
      ))}
    </div>
  );
}

type Props = { phase: Phase; t: Strings; onTap: () => void; onCancel: () => void; compact?: boolean };

/** The microphone orb. Its look follows the assistant state (spec §4.2). */
export function Orb({ phase, t, onTap, onCancel, compact = false }: Props) {
  const locked = phase === "authentication";
  const busy = phase === "listening" || phase === "processing" || phase === "speaking";
  const caption =
    phase === "listening"
      ? t.voice.listening
      : phase === "processing"
        ? t.voice.processing
        : phase === "speaking"
          ? t.voice.speaking
          : locked
            ? t.voice.micOff
            : t.voice.tapToSpeak;

  const look = ORB_LOOK[phase];
  const own = OWN_COLOUR.includes(phase);
  const Icon = ICONS[phase] ?? Mic;

  // When a card needs the room, the orb shrinks to a small button beside its caption.
  if (compact) {
    return (
      <div className="flex items-center justify-center gap-3">
        <button
          type="button"
          onClick={onTap}
          aria-label={t.voice.tapToSpeak}
          className={`${own ? "" : "companion "}grid size-14 place-items-center rounded-full text-white [&.companion]:text-accent focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent`}
          style={own ? { background: sphere(look.core), boxShadow: halo(look.glow, 0.5) } : undefined}
        >
          <Mic {...ICON} size={24} strokeWidth={2} />
        </button>
        <p className="text-sm font-medium text-muted">{caption}</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="flex h-10 items-center">
        {phase === "listening" && <Wave tone="listen" />}
        {phase === "speaking" && <Wave tone="speak" />}
      </div>

      <div className="relative grid size-44 place-items-center">
        {/* The companion: a lit sphere that breathes when ready, with a light ring while listening. */}
        <span aria-hidden="true" className="absolute inset-0 rounded-full bg-accent/10" />
        {phase === "ready" && <span aria-hidden="true" className="breathe absolute inset-6 rounded-full bg-accent/15" />}
        {phase === "listening" && <span aria-hidden="true" className="companion-ring spin-slow absolute inset-1 rounded-full" />}
        {phase === "processing" && <span aria-hidden="true" className="pulse-ring absolute inset-6 rounded-full bg-gradient-to-br from-accent/40 to-brand/30" />}
        <button
          type="button"
          onClick={onTap}
          disabled={locked || busy}
          aria-label={locked ? t.voice.micOff : t.voice.tapToSpeak}
          data-orb-phase={phase}
          className={`relative grid size-28 place-items-center rounded-full text-white transition-transform [&.companion]:text-accent focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent ${own ? "" : "companion"}`}
          style={own ? { background: sphere(look.core), boxShadow: halo(look.glow) } : undefined}
        >
          <Icon {...ICON} size={34} strokeWidth={2} />
        </button>
      </div>

      <p className="text-sm font-medium text-muted" aria-live="polite">
        {caption}
      </p>

      {busy && (
        <button
          type="button"
          onClick={onCancel}
          className="min-h-12 rounded-full border border-line bg-surface px-6 text-base font-medium hover:border-error hover:text-error"
        >
          {t.voice.cancel}
        </button>
      )}
    </div>
  );
}
