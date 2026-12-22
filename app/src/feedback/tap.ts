/**
 * A tap you can feel: every button, link, tick box and choice gives a soft click and a light buzz,
 * so a tap never feels like touching nothing.
 *
 * - In the Android app: the phone's own click sound and haptic (they follow the phone's touch
 *   sound and vibration settings).
 * - In a phone browser: a short buzz where the browser allows it (Android Chrome; iPhones don't),
 *   and a very short, quiet click made on the page.
 * - Off when the person turns tap sounds off (Profile), or when the page is hidden.
 */
import { nativeApi } from "../native/bridge";

const KEY = "tapSounds";
const TAPPABLE = 'button, a[href], [role="button"], [role="radio"], [role="checkbox"], [role="tab"], input[type="checkbox"], input[type="radio"], summary, label';

export function tapSoundsOn(): boolean {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}

export function setTapSounds(on: boolean): void {
  try {
    localStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    // Private mode: back on next visit.
  }
}

/** The element a tap landed on that should answer, or null (plain text, disabled buttons). */
export function tappable(target: EventTarget | null): Element | null {
  const el = target && typeof (target as Element).closest === "function" ? (target as Element).closest(TAPPABLE) : null;
  if (!el) return null;
  if (el.matches(":disabled, [aria-disabled='true']")) return null;
  return el;
}

let audio: AudioContext | null = null;

/** A 25 ms click: a quick falling tone, quiet. Made on the page, so nothing is downloaded. */
function click(): void {
  const Ctx = (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return;
  try {
    audio ??= new Ctx();
    if (audio.state === "suspended") void audio.resume();
    const t = audio.currentTime;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(1400, t);
    osc.frequency.exponentialRampToValueAtTime(600, t + 0.025);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.06, t + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
    osc.connect(gain).connect(audio.destination);
    osc.start(t);
    osc.stop(t + 0.035);
  } catch {
    // No sound on this browser: the tap still works.
  }
}

/** One tap's feedback. */
export function tapFeedback(): void {
  if (!tapSoundsOn() || (typeof document !== "undefined" && document.hidden)) return;
  const api = nativeApi();
  if (api?.tap) {
    api.tap();
    return;
  }
  try {
    navigator.vibrate?.(10);
  } catch {
    // Not allowed here.
  }
  click();
}

/** Listen once for the whole app: a tap on anything tappable answers. */
export function installTapFeedback(doc: Document = document): () => void {
  const onDown = (e: PointerEvent) => {
    if (e.button !== 0 || !tappable(e.target)) return;
    tapFeedback();
  };
  doc.addEventListener("pointerdown", onDown, { passive: true });
  return () => doc.removeEventListener("pointerdown", onDown);
}
