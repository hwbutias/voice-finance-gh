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
  ready: { core: ["#9be8ff", "#2f8cff", "#1a2fb8"], glow: "47,140,255", motion: "breathe" },
  listening: { core: ["#b6f6ff", "#00d9ff", "#176bff"], glow: "0,217,255", motion: "spin" },
  processing: { core: ["#d6c2ff", "#853bff", "#3a1a9e"], glow: "133,59,255", motion: "pulse" },
  speaking: { core: ["#9be8ff", "#176bff", "#853bff"], glow: "80,120,255", motion: "wave" },
  clarification: { core: ["#ffe6a8", "#f5b73b", "#8a5a00"], glow: "245,183,59", motion: "" },
  prepared: { core: ["#b6f6ff", "#00d9ff", "#0b5fd1"], glow: "0,217,255", motion: "" },
  authentication: { core: ["#c9d4ff", "#5a6cff", "#24307a"], glow: "90,108,255", motion: "" },
  success: { core: ["#c2f7e4", "#34d6a0", "#0b7a58"], glow: "52,214,160", motion: "" },
  failure: { core: ["#ffc7d0", "#ff5c7a", "#8a1630"], glow: "255,92,122", motion: "" },
};
/** States with a colour of their own (the rest use the companion sphere). */
const OWN_COLOUR: readonly Phase[] = ["clarification", "prepared", "authentication", "success", "failure"];
const sphere = ([a, b, c]: [string, string, string]) => `radial-gradient(circle at 34% 28%, #ffffff 0%, ${a} 12%, ${b} 42%, ${c} 75%, #070b22 100%)`;
const halo = (rgb: string, k = 1) => `0 0 ${32 * k}px ${6 * k}px rgba(${rgb},0.55), 0 0 ${80 * k}px ${18 * k}px rgba(${rgb},0.25)`;
const ICONS: Partial<Record<Phase, typeof Mic>> = { clarification: CircleQuestionMark, prepared: ShieldCheck, authentication: Lock, success: Check, failure: TriangleAlert };

function Wave({ tone }: { tone: "listen" | "speak" }) {
  const heights = [10, 18, 28, 36, 28, 18, 10, 18, 28];
  return (
    <div className="flex h-10 items-center gap-1" aria-hidden="true">
      {heights.map((h, i) => (
        <span
          key={i}
          className={`wave-bar w-1.5 rounded-full shadow-[0_0_8px_rgba(0,217,255,0.6)] ${tone === "listen" ? "bg-gradient-to-b from-glow-cyan to-glow-violet" : i % 2 ? "bg-glow-cyan" : "bg-glow-violet"}`}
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
          className={`${own ? "" : "companion "}grid size-14 place-items-center rounded-full text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent`}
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
        <span aria-hidden="true" className="absolute inset-0 rounded-full bg-[radial-gradient(circle,rgba(0,217,255,0.25)_0%,rgba(133,59,255,0.18)_45%,transparent_70%)]" />
        {phase === "ready" && <span aria-hidden="true" className="breathe absolute inset-6 rounded-full bg-[radial-gradient(circle,rgba(47,140,255,0.55)_0%,rgba(133,59,255,0.3)_55%,transparent_72%)]" />}
        {phase === "listening" && <span aria-hidden="true" className="companion-ring spin-slow absolute inset-1 rounded-full shadow-[0_0_40px_rgba(0,217,255,0.55)]" />}
        {phase === "processing" && <span aria-hidden="true" className="pulse-ring absolute inset-6 rounded-full bg-gradient-to-br from-glow-cyan/60 to-glow-violet/60" />}
        <button
          type="button"
          onClick={onTap}
          disabled={locked || busy}
          aria-label={locked ? t.voice.micOff : t.voice.tapToSpeak}
          data-orb-phase={phase}
          className={`relative grid size-28 place-items-center rounded-full text-white transition-transform focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent ${own ? "" : "companion"}`}
          style={own ? { background: sphere(look.core), boxShadow: halo(look.glow) } : undefined}
        >
          <Icon {...ICON} size={34} strokeWidth={2} className="drop-shadow-[0_1px_6px_rgba(7,11,34,0.6)]" />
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
