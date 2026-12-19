/**
 * Voice mode: the whole screen for talking (the approved design, 19 Dec). One orb that moves with
 * the person's voice and with the reply, live captions, and three controls: mute, End, type.
 * The status word always says the state, so colour is never the only signal.
 */
import { useEffect, useState } from "react";
import { Keyboard, Mic, MicOff, X } from "lucide-react";
import type { Strings } from "../../i18n";
import { onMicLevel } from "../../native/bridge";
import { ICON } from "../icon";

export type VoiceModeStatus = "listening" | "thinking" | "speaking" | "paused";

type Props = {
  t: Strings;
  languageLabel: string;
  status: VoiceModeStatus;
  /** What the person is saying now, or said last. */
  heard: string;
  /** The assistant's latest words, and while it speaks how far it has got (0 to 1). */
  reply: string;
  progress: number | null;
  /** A short line about what the phone is doing (MTN's menu), if anything. */
  chip?: string | null;
  muted: boolean;
  onOrb: () => void;
  onMute: () => void;
  onEnd: () => void;
  onType: () => void;
  onDetails?: (() => void) | null;
};

const LOOKS: Record<VoiceModeStatus, { base: string; blobs: [string, string, string]; halo: string; word: string }> = {
  listening: { base: "#0b2a8a", blobs: ["#00d9ff", "#176bff", "#4fe3ff"], halo: "0,217,255", word: "text-[#7fd8ff]" },
  thinking: { base: "#2a1270", blobs: ["#853bff", "#ff4fd8", "#176bff"], halo: "133,59,255", word: "text-[#c9a8ff]" },
  speaking: { base: "#10237a", blobs: ["#176bff", "#853bff", "#00d9ff"], halo: "80,120,255", word: "text-[#7fd8ff]" },
  paused: { base: "#0d1d5c", blobs: ["#2f8cff", "#1a2fb8", "#6a8cff"], halo: "47,140,255", word: "text-muted" },
};

export function VoiceMode(p: Props) {
  const m = p.t.voice.mode;
  const look = LOOKS[p.status];
  // The phone app reports the microphone level; on the web the orb breathes on its own.
  const [level, setLevel] = useState(0);
  useEffect(() => onMicLevel((l) => setLevel((old) => old * 0.6 + l * 0.4)), []);
  useEffect(() => {
    if (p.status !== "listening") setLevel(0);
  }, [p.status]);
  const scale = p.status === "listening" ? 1 + level * 0.12 : p.status === "speaking" ? 0.98 : 1;
  const words = p.reply.split(/\s+/).filter(Boolean);
  const lit = p.progress === null ? words.length : Math.ceil(words.length * p.progress);
  const statusWord = p.status === "listening" ? m.listening : p.status === "thinking" ? m.thinking : p.status === "speaking" ? m.speaking : m.paused;

  return (
    <section
      role="dialog"
      aria-modal="true"
      aria-label={m.title}
      data-testid="voice-mode"
      data-status={p.status}
      className="absolute inset-0 z-30 flex flex-col overflow-hidden px-5 pt-4 pb-6 text-[#eef4ff] bg-[radial-gradient(120%_70%_at_50%_38%,#0e2a6e_0%,#081133_45%,#03050f_100%)]"
    >
      <div className="flex items-center justify-between">
        <span className="rounded-full border border-white/12 bg-white/8 px-3 py-1 text-xs">{p.languageLabel}</span>
        <span className="flex items-center gap-1.5 text-sm text-[#a3b2d6]">
          <span className="size-2 rounded-full bg-[#34d6a0] shadow-[0_0_8px_#34d6a0]" aria-hidden="true" />
          {m.title}
        </span>
        <button type="button" onClick={p.onEnd} aria-label={p.t.voice.close} className="grid size-11 place-items-center rounded-full bg-white/8 focus-visible:outline-2 focus-visible:outline-accent">
          <X {...ICON} size={20} />
        </button>
      </div>

      {p.chip && (
        <p data-testid="voice-mode-chip" className="mx-auto mt-3 max-w-full rounded-xl border border-[#34d6a0]/30 bg-[#34d6a0]/12 px-3 py-1.5 text-center text-xs text-[#34d6a0]">
          {p.chip}
        </p>
      )}

      <div className="grid flex-1 place-items-center">
        <button
          type="button"
          onClick={p.onOrb}
          aria-label={m.orb}
          disabled={p.status !== "paused"}
          className="relative size-48 rounded-full focus-visible:outline-2 focus-visible:outline-offset-8 focus-visible:outline-accent"
        >
          <span aria-hidden="true" className="vm-halo absolute -inset-12 rounded-full blur-xl" style={{ background: `radial-gradient(circle, rgba(${look.halo},0.55), rgba(${look.halo},0.2) 55%, transparent 72%)` }} />
          <span
            aria-hidden="true"
            className={`absolute inset-0 overflow-hidden rounded-full transition-transform duration-150 ${p.status === "thinking" ? "vm-swirl" : p.status === "paused" ? "breathe" : ""}`}
            style={{ background: look.base, transform: `scale(${scale})` }}
          >
            <span className="vm-blob vm-blob-a absolute -left-3 top-2 size-36 rounded-full" style={{ background: look.blobs[0] }} />
            <span className="vm-blob vm-blob-b absolute -right-4 top-10 size-32 rounded-full" style={{ background: look.blobs[1] }} />
            <span className="vm-blob vm-blob-c absolute -bottom-8 left-10 size-28 rounded-full" style={{ background: look.blobs[2] }} />
          </span>
          <span aria-hidden="true" className="absolute inset-0 rounded-full bg-[radial-gradient(circle_at_32%_26%,rgba(255,255,255,0.95)_0%,rgba(255,255,255,0.25)_14%,transparent_34%),radial-gradient(circle_at_70%_80%,rgba(0,0,0,0.35),transparent_55%)]" />
          {(p.status === "listening" || p.status === "speaking") && <span aria-hidden="true" className="companion-ring spin-slow absolute -inset-2.5 rounded-full opacity-80" />}
          {p.status === "paused" && (
            <span className="absolute inset-0 grid place-items-center">
              <Mic {...ICON} size={36} className="drop-shadow-[0_1px_6px_rgba(7,11,34,0.6)]" />
            </span>
          )}
        </button>
      </div>

      <p className={`text-center text-sm font-medium tracking-wider uppercase ${look.word}`} aria-live="polite">
        {statusWord}
      </p>
      <p data-testid="voice-mode-heard" className="mt-1 min-h-5 text-center text-sm text-[#a3b2d6]">
        {p.heard ? (p.status === "listening" ? `“${p.heard}”` : `${m.you}: “${p.heard}”`) : ""}
      </p>
      <p data-testid="voice-mode-reply" className="mt-2 min-h-20 text-center text-lg leading-snug font-medium">
        {words.length ? (
          words.map((w, i) => (
            <span key={i} className={i < lit ? "" : "text-white/35"}>
              {w}{" "}
            </span>
          ))
        ) : (
          <span className="text-white/35">{m.hint}</span>
        )}
      </p>
      {p.onDetails && (
        <button type="button" onClick={p.onDetails} className="mx-auto mt-1 min-h-10 rounded-full border border-white/15 px-4 text-sm">
          {m.details}
        </button>
      )}

      <div className="mt-4 flex items-start justify-between px-2">
        <ControlButton label={p.muted ? m.unmute : m.mute} onClick={p.onMute} pressed={p.muted}>
          {p.muted ? <MicOff {...ICON} size={22} /> : <Mic {...ICON} size={22} />}
        </ControlButton>
        <div className="flex flex-col items-center gap-1">
          <button type="button" onClick={p.onEnd} aria-label={m.end} className="grid size-18 place-items-center rounded-full bg-[#ff3b5c] shadow-[0_0_26px_rgba(255,59,92,0.55)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent">
            <X {...ICON} size={28} strokeWidth={2.4} />
          </button>
          <span className="text-xs text-[#a3b2d6]">{m.end}</span>
        </div>
        <ControlButton label={m.type} onClick={p.onType}>
          <Keyboard {...ICON} size={22} />
        </ControlButton>
      </div>
    </section>
  );
}

function ControlButton({ label, onClick, pressed, children }: { label: string; onClick: () => void; pressed?: boolean; children: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-1">
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        aria-pressed={pressed}
        className="grid size-14 place-items-center rounded-full border border-white/12 bg-white/8 focus-visible:outline-2 focus-visible:outline-accent aria-pressed:bg-white/20"
      >
        {children}
      </button>
      <span className="text-xs text-[#a3b2d6]">{label}</span>
    </div>
  );
}
