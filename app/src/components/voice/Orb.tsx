import { Check, Lock, Mic, TriangleAlert } from "lucide-react";
import type { Phase } from "../../voice/session";
import type { Strings } from "../../i18n";
import { ICON } from "../icon";

/** One look per assistant state (the approved "orb states" board). Colour is never the only signal: the caption always says it. */
export const ORB_LOOK: Record<Phase, { core: [string, string, string]; glow: string; motion: "" | "orb-float" | "orb-spin" | "orb-beat" }> = {
  ready: { core: ["#9be8ff", "#2f8cff", "#1a2fb8"], glow: "47,140,255", motion: "orb-float" },
  listening: { core: ["#b6f6ff", "#00d9ff", "#176bff"], glow: "0,217,255", motion: "orb-beat" },
  processing: { core: ["#d6c2ff", "#853bff", "#3a1a9e"], glow: "133,59,255", motion: "orb-spin" },
  speaking: { core: ["#9be8ff", "#176bff", "#853bff"], glow: "80,120,255", motion: "orb-beat" },
  clarification: { core: ["#ffe6a8", "#f5b73b", "#8a5a00"], glow: "245,183,59", motion: "orb-float" },
  prepared: { core: ["#b6f6ff", "#00d9ff", "#0b5fd1"], glow: "0,217,255", motion: "" },
  authentication: { core: ["#c9d4ff", "#5a6cff", "#24307a"], glow: "90,108,255", motion: "" },
  success: { core: ["#c2f7e4", "#34d6a0", "#0b7a58"], glow: "52,214,160", motion: "" },
  failure: { core: ["#ffc7d0", "#ff5c7a", "#8a1630"], glow: "255,92,122", motion: "" },
};

const sphere = ([a, b, c]: [string, string, string]) =>
  `radial-gradient(circle at 34% 28%, #ffffff 0%, ${a} 12%, ${b} 42%, ${c} 75%, #070b22 100%)`;
const halo = (rgb: string, strength = 1) => `0 0 ${32 * strength}px ${6 * strength}px rgba(${rgb},0.55), 0 0 ${80 * strength}px ${18 * strength}px rgba(${rgb},0.25)`;

/** The glowing sphere on its own, for Home's hero and the assistant. Decorative: callers label the button around it. */
export function OrbSphere({ phase, size, className = "" }: { phase: Phase; size: number; className?: string }) {
  const look = ORB_LOOK[phase];
  return (
    <span
      aria-hidden="true"
      data-orb-phase={phase}
      className={`${/\b(absolute|fixed)\b/.test(className) ? "" : "relative "}block rounded-full ${look.motion === "orb-spin" ? "" : look.motion} ${className}`}
      style={{ width: size, height: size, background: sphere(look.core), boxShadow: `${halo(look.glow, size / 120)}, inset ${-size / 8}px ${-size / 7}px ${size / 3.5}px rgba(133,59,255,0.45)` }}
    >
      {look.motion === "orb-spin" && (
        // Processing: a slow swirl of light around the sphere.
        <span
          className="orb-spin absolute -inset-1.5 rounded-full"
          style={{ background: "conic-gradient(from 0deg, rgba(0,217,255,0), rgba(0,217,255,0.7), rgba(133,59,255,0.8), rgba(0,217,255,0))", mask: "radial-gradient(circle, transparent 62%, #000 64%)" }}
        />
      )}
    </span>
  );
}

function Wave({ tone }: { tone: "listen" | "speak" }) {
  const heights = [10, 18, 28, 36, 28, 18, 10, 18, 28];
  return (
    <div className="flex h-10 items-center gap-1" aria-hidden="true">
      {heights.map((h, i) => (
        <span
          key={i}
          className="wave-bar w-1.5 rounded-full"
          style={{
            height: h,
            animationDelay: `${i * 0.09}s`,
            background: tone === "listen" ? "linear-gradient(180deg,#00d9ff,#176bff)" : "linear-gradient(180deg,#176bff,#853bff)",
            boxShadow: "0 0 8px rgba(0,217,255,0.5)",
          }}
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

  // When a card needs the room, the orb shrinks to a small button beside its caption.
  if (compact) {
    return (
      <div className="flex items-center justify-center gap-3">
        <button
          type="button"
          onClick={onTap}
          aria-label={t.voice.tapToSpeak}
          className="relative grid size-14 place-items-center rounded-full text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
          style={{ background: sphere(look.core), boxShadow: halo(look.glow, 0.5) }}
        >
          <Mic {...ICON} size={24} strokeWidth={2} className="drop-shadow" />
        </button>
        <p className="text-sm font-medium text-muted">{caption}</p>
      </div>
    );
  }

  const Icon = locked ? Lock : phase === "success" ? Check : phase === "failure" ? TriangleAlert : Mic;
  return (
    <div className="flex flex-col items-center gap-3">
      <div className="flex h-10 items-center">
        {phase === "listening" && <Wave tone="listen" />}
        {phase === "speaking" && <Wave tone="speak" />}
      </div>

      <div className="relative grid size-32 place-items-center">
        {phase === "listening" && (
          <span className="pulse-ring absolute inset-2 rounded-full" style={{ background: `rgba(${look.glow},0.35)` }} aria-hidden="true" />
        )}
        <OrbSphere phase={phase} size={112} className="absolute" />
        <button
          type="button"
          onClick={onTap}
          disabled={locked || busy}
          aria-label={locked ? t.voice.micOff : t.voice.tapToSpeak}
          className="relative grid size-28 place-items-center rounded-full text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent disabled:cursor-default"
        >
          <Icon {...ICON} size={34} strokeWidth={2} className="drop-shadow-[0_1px_6px_rgba(7,11,34,0.6)]" />
        </button>
      </div>

      <p className="font-display text-base font-medium" aria-live="polite">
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
