/**
 * The pop-up's light: a glowing orb with diamond-like rainbow fire and small twinkles around it.
 * Calm when idle; brighter, turning and twinkling while listening or speaking.
 */
const STAR = "M12 0 L14 10 L24 12 L14 14 L12 24 L10 14 L0 12 L10 10 Z";

export function Glow({ size, live }: { size: number; live: boolean }) {
  return (
    <span aria-hidden className={`glow ${live ? "glow-live" : ""}`} style={{ width: size, height: size }} data-testid="glow">
      <span className="glow-fire" />
      <span className="glow-core" />
      {[
        { x: "-14%", y: "8%", s: 0.32, d: "0s" },
        { x: "92%", y: "-6%", s: 0.24, d: "0.6s" },
        { x: "86%", y: "82%", s: 0.2, d: "1.1s" },
      ].map((t, i) => (
        <svg key={i} className="glow-twinkle" viewBox="0 0 24 24" style={{ left: t.x, top: t.y, width: size * t.s, height: size * t.s, animationDelay: t.d }}>
          <path d={STAR} fill="#ffffff" />
        </svg>
      ))}
    </span>
  );
}

/** Small twinkles on the card itself, like light catching a cut stone. */
export function CardSparkles() {
  return (
    <span aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]">
      {[
        { x: "8%", y: "10%", s: 9, d: "0.2s" },
        { x: "88%", y: "16%", s: 12, d: "1.4s" },
        { x: "72%", y: "70%", s: 8, d: "2.3s" },
        { x: "30%", y: "86%", s: 10, d: "0.9s" },
      ].map((t, i) => (
        <svg key={i} className="glow-twinkle" viewBox="0 0 24 24" style={{ left: t.x, top: t.y, width: t.s, height: t.s, animationDelay: t.d }}>
          <path d={STAR} fill="#ffffff" />
        </svg>
      ))}
    </span>
  );
}
