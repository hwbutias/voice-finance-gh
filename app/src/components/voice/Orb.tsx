import { Lock, Mic } from "lucide-react";
import type { Phase } from "../../voice/session";
import type { Strings } from "../../i18n";
import { ICON } from "../icon";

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

  // When a card needs the room, the orb shrinks to a small button beside its caption.
  if (compact) {
    return (
      <div className="flex items-center justify-center gap-3">
        <button
          type="button"
          onClick={onTap}
          aria-label={t.voice.tapToSpeak}
          className="companion grid size-14 place-items-center rounded-full text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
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
          className={`relative grid size-28 place-items-center rounded-full transition-transform focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent ${
            locked ? "bg-line text-muted" : "companion text-white"
          }`}
        >
          {locked ? <Lock {...ICON} size={30} /> : <Mic {...ICON} size={34} strokeWidth={2} />}
        </button>
        {locked && (
          <span className="absolute right-6 bottom-6 grid size-8 place-items-center rounded-full bg-brand text-hero-text ring-4 ring-canvas">
            <Lock {...ICON} size={14} />
          </span>
        )}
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
