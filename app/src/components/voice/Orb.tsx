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

  // When a card needs the room, the orb shrinks to a small button beside its caption.
  if (compact) {
    return (
      <div className="flex items-center justify-center gap-3">
        <button
          type="button"
          onClick={onTap}
          aria-label={t.voice.tapToSpeak}
          className="grid size-14 place-items-center rounded-full bg-accent text-[#171C46] shadow-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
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

      <div className="relative grid size-24 place-items-center">
        {phase === "processing" && (
          <span className="pulse-ring absolute inset-0 rounded-full bg-gradient-to-br from-brand to-accent" aria-hidden="true" />
        )}
        {phase === "listening" && (
          // The one place a gradient is allowed: the active voice orb.
          <span className="absolute -inset-2 rounded-full bg-gradient-to-br from-brand/40 to-accent/60 blur-md" aria-hidden="true" />
        )}
        <button
          type="button"
          onClick={onTap}
          disabled={locked || busy}
          aria-label={locked ? t.voice.micOff : t.voice.tapToSpeak}
          className={`relative grid size-20 place-items-center rounded-full shadow-lg transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent ${
            locked ? "bg-line text-muted shadow-none" : "bg-accent text-[#171C46]"
          }`}
        >
          {locked ? <Lock {...ICON} size={30} /> : <Mic {...ICON} size={32} strokeWidth={2} />}
        </button>
        {locked && (
          <span className="absolute -right-1 -bottom-1 grid size-8 place-items-center rounded-full bg-brand text-hero-text ring-4 ring-canvas">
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
