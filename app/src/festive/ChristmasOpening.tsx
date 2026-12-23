/**
 * The Christmas opening: the screen dims to a night sky, light snow falls, the Star of Bethlehem
 * glows, "Merry Christmas · Christ is born" with Isaiah 9:6, soft bells, a gentle shake; then it
 * fades and the app (or the pop-up) carries on. About 2.6 seconds; a tap skips it. With reduced
 * motion on, a still glow (no falling snow, no shake).
 */
import { useEffect, useMemo, useRef } from "react";
import { reducedMotion, ringBells } from "./christmas";

const WORDS = {
  en: { eyebrow: "Merry Christmas", title: "Christ is born", verse: "“For unto us a child is born.” Isaiah 9:6" },
  tw: { eyebrow: "Bronya pa", title: "Wɔawo Kristo", verse: "“Wɔawo abofra ama yɛn.” Yesaia 9:6" },
};

export const OPENING_MS = 2600;

export function ChristmasOpening({ language, onDone }: { language: "en" | "tw"; onDone: () => void }) {
  const w = WORDS[language];
  const still = useMemo(reducedMotion, []);
  const done = useRef(false);
  const finish = () => {
    if (done.current) return;
    done.current = true;
    onDone();
  };
  useEffect(() => {
    ringBells();
    const t = setTimeout(finish, OPENING_MS);
    return () => clearTimeout(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Fixed "random" places, so every opening looks the same.
  const lights = useMemo(() => {
    let r = 7;
    const rnd = () => ((r = (r * 16807) % 2147483647), r / 2147483647);
    return Array.from({ length: 46 }, (_, i) => ({
      streak: i % 3 === 0,
      left: rnd() * 100,
      top: rnd() * 100,
      size: i % 3 === 0 ? 24 + rnd() * 50 : 1.5 + rnd() * 3,
      delay: rnd() * 1.2,
      speed: 1.6 + rnd() * 1.4,
      opacity: 0.4 + rnd() * 0.6,
    }));
  }, []);
  return (
    <div
      className={`xmas-opening fixed inset-0 z-[200] overflow-hidden ${still ? "" : "xmas-shake"}`}
      data-testid="christmas-opening"
      role="img"
      aria-label={`${w.eyebrow}. ${w.title}.`}
      onClick={finish}
      style={{ animationDuration: `${OPENING_MS}ms` }}
    >
      {!still &&
        lights.map((l, i) => (
          <i
            key={i}
            aria-hidden
            className={l.streak ? "xmas-streak" : "xmas-flake"}
            style={{
              left: `${l.left}%`,
              top: `${l.top - 40}%`,
              ...(l.streak ? { height: l.size } : { width: l.size, height: l.size }),
              opacity: l.opacity,
              animationDelay: `${l.delay}s`,
              animationDuration: `${l.speed}s`,
            }}
          />
        ))}
      <div aria-hidden className="xmas-beam" />
      <div aria-hidden className="xmas-star">
        <svg viewBox="0 0 100 100">
          <path d="M50 2 L56 44 L98 50 L56 56 L50 98 L44 56 L2 50 L44 44 Z" fill="#fff4d6" />
          <path d="M50 22 L53 47 L78 50 L53 53 L50 78 L47 53 L22 50 L47 47 Z" fill="#ffe3a0" opacity=".8" transform="rotate(45 50 50)" />
        </svg>
      </div>
      <div className="xmas-words">
        <p className="xmas-eyebrow">{w.eyebrow}</p>
        <p className="font-display xmas-title">{w.title}</p>
        <p className="font-display xmas-verse">{w.verse}</p>
      </div>
    </div>
  );
}
