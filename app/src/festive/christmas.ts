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
 * Soft bells: a falling scale, the opening of the carol "Joy to the World" (Lowell Mason, 1839,
 * public domain), made here on the phone (no sound file). About 1.9 seconds. Quiet when voice
 * replies are muted.
 */
export function ringBells(): void {
  if (localStorage.getItem("voiceReplies") === "muted") return;
  const Ctx = (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext
    ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return;
  try {
    const ctx = new Ctx();
    const notes = [1046.5, 987.77, 880, 783.99, 698.46, 659.25, 587.33, 523.25]; // C6 B5 A5 G5 F5 E5 D5 C5
    const beats = [0, 0.3, 0.45, 0.6, 0.9, 1.05, 1.2, 1.35];
    notes.forEach((f, i) => {
      const t = ctx.currentTime + 0.05 + beats[i]!;
      // A bell: the note plus a bright partial, each fading out.
      for (const [mult, level] of [
        [1, 0.16],
        [2.76, 0.05],
      ] as const) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.value = f * mult;
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(level, t + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + (i === notes.length - 1 ? 1.1 : 0.6));
        osc.connect(gain).connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 1.2);
      }
    });
    setTimeout(() => void ctx.close(), 3200);
  } catch {
    // No sound: the opening still shows.
  }
}
