/**
 * Christmas (the birth of Jesus Christ): a short opening of light snow, the Star of Bethlehem and
 * soft bells, shown in the season only. Design: docs/previews/popup-luxury-festive.png.
 */

/** 20 December to 6 January (Epiphany), in the phone's own time. */
export function christmasSeason(now: Date = new Date()): boolean {
  const m = now.getMonth();
  const d = now.getDate();
  return (m === 11 && d >= 20) || (m === 0 && d <= 6);
}

/** The app's own opening plays once a day (the pop-up plays it each time the power button opens it). */
export function openingDueToday(now: Date = new Date(), store: Pick<Storage, "getItem" | "setItem"> = localStorage): boolean {
  if (!christmasSeason(now)) return false;
  const today = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
  if (store.getItem("christmasOpening") === today) return false;
  store.setItem("christmasOpening", today);
  return true;
}

/**
 * Whether this page load shows the opening: ?festive=1 always, ?festive=0 never; automated
 * browsers (the test suite) skip it unless they ask, so it doesn't cover every test's screen.
 */
export function festiveWanted(): boolean {
  const asked = new URLSearchParams(window.location.search).get("festive");
  if (asked === "1") return true;
  if (asked === "0") return false;
  if (import.meta.env.MODE === "test") return false;
  return !(navigator as Navigator & { webdriver?: boolean }).webdriver;
}

export function reducedMotion(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * The carol "Joy to the World" (tune "Antioch", Lowell Mason 1839: public domain), its first
 * verse, on soft bells made here on the phone (no sound file). [note, beats].
 */
const N: Record<string, number> = { D4: 293.66, E4: 329.63, "F#4": 369.99, G4: 392, A4: 440, B4: 493.88, "C#5": 554.37, D5: 587.33 };
const CAROL: Array<[string, number]> = [
  // Joy to the world, the Lord is come
  ["D5", 1.5], ["C#5", 0.5], ["B4", 0.75], ["A4", 0.25], ["G4", 1.5], ["F#4", 0.5], ["E4", 1], ["D4", 1.5],
  // Let earth receive her King
  ["A4", 0.5], ["B4", 1.5], ["B4", 0.5], ["C#5", 1.5], ["C#5", 0.5], ["D5", 2.5],
  // Let every heart prepare Him room
  ["D5", 0.5], ["D5", 0.5], ["C#5", 0.5], ["B4", 0.5], ["A4", 0.5], ["A4", 0.75], ["G4", 0.25], ["F#4", 0.5],
  ["D5", 0.5], ["D5", 0.5], ["C#5", 0.5], ["B4", 0.5], ["A4", 0.5], ["A4", 0.75], ["G4", 0.25], ["F#4", 0.5],
  // And heaven and nature sing, and heaven and nature sing
  ["F#4", 0.5], ["F#4", 0.5], ["F#4", 0.5], ["F#4", 0.5], ["F#4", 0.25], ["G4", 0.25], ["A4", 1.5],
  ["G4", 0.25], ["F#4", 0.25], ["E4", 0.5], ["E4", 0.5], ["E4", 0.5], ["E4", 0.25], ["F#4", 0.25], ["G4", 1.5],
  // And heaven, and heaven and nature sing
  ["F#4", 0.25], ["E4", 0.25], ["D4", 0.5], ["D5", 1], ["B4", 0.5], ["A4", 0.75], ["G4", 0.25], ["F#4", 0.5], ["G4", 0.5],
  ["F#4", 1], ["E4", 1], ["D4", 2.5],
];
const BEAT = 0.5;
/** How long the carol plays, in milliseconds. */
export const CAROL_MS = Math.round(CAROL.reduce((sum, [, beats]) => sum + beats, 0) * BEAT * 1000);

/**
 * Plays the carol on bells (an octave up, soft). Quiet when voice replies are muted. Returns a
 * stop function (a tap on the opening stops it at once).
 */
export function ringBells(): () => void {
  if (localStorage.getItem("voiceReplies") === "muted") return () => {};
  const Ctx = (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext
    ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return () => {};
  try {
    const ctx = new Ctx();
    let t = ctx.currentTime + 0.1;
    for (const [note, beats] of CAROL) {
      const f = N[note]! * 2;
      // A bell: the note plus a bright partial, each fading out.
      for (const [mult, level, ring] of [
        [1, 0.13, 1.4],
        [2.76, 0.035, 0.6],
        [5.4, 0.012, 0.3],
      ] as const) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.value = f * mult;
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(level, t + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + ring);
        osc.connect(gain).connect(ctx.destination);
        osc.start(t);
        osc.stop(t + ring + 0.05);
      }
      t += beats * BEAT;
    }
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      clearTimeout(closeLater);
      ctx.close().catch(() => {});
    };
    const closeLater = setTimeout(close, CAROL_MS + 2500);
    return close;
  } catch {
    return () => {};
  }
}
