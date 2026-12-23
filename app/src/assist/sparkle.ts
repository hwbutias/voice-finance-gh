/**
 * The pop-up's opening sound: a quick sparkle (bright notes rising, like light on a diamond),
 * then a short, soft chord. Made on the phone, no sound file. Silent when voice replies are
 * muted. Returns how long to wait before the microphone opens, so it never hears the sound.
 */
export function playSparkle(withChord: boolean): number {
  if (localStorage.getItem("voiceReplies") === "muted") return 0;
  const Ctx =
    (window as unknown as { AudioContext?: typeof AudioContext }).AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return 0;
  try {
    const ctx = new Ctx();
    const ping = (freq: number, at: number, level: number, length: number, type: OscillatorType = "sine") => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      const t = ctx.currentTime + at;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(level, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + length + 0.05);
    };
    // Sparkle: a rising pentatonic run, high and quick.
    [1567.98, 1760, 2093, 2349.32, 2637.02, 3135.96].forEach((f, i) => ping(f, 0.02 + i * 0.055, 0.06, 0.35));
    // Music: a soft major chord swelling under it (C, E, G, C).
    if (withChord) [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => ping(f, 0.3 + i * 0.03, 0.05, 1.2, "triangle"));
    setTimeout(() => void ctx.close(), 2200);
    return withChord ? 1500 : 650;
  } catch {
    return 0;
  }
}
