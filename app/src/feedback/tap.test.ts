import { afterEach, describe, expect, it, vi } from "vitest";
import { installTapFeedback, setTapSounds, tappable } from "./tap";

const store = new Map<string, string>();
vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
vi.stubGlobal("window", globalThis);

/** A stand-in element: what closest() finds and whether it is disabled. */
const el = (found: { disabled?: boolean } | null) =>
  ({ closest: () => (found ? { matches: () => found.disabled === true } : null) }) as unknown as EventTarget;

describe("taps you can feel", () => {
  afterEach(() => {
    delete (globalThis as unknown as { VFNative?: unknown }).VFNative;
    store.clear();
  });

  it("answers tappable things, not plain text or disabled buttons", () => {
    expect(tappable(el({}))).not.toBeNull();
    expect(tappable(el({ disabled: true }))).toBeNull();
    expect(tappable(el(null))).toBeNull();
    expect(tappable(null)).toBeNull();
  });

  it("uses the phone's own click and buzz in the Android app, and stays quiet when switched off", () => {
    const tap = vi.fn();
    (globalThis as unknown as { VFNative: unknown }).VFNative = { tap };
    let handler: ((e: { button: number; target: EventTarget }) => void) | null = null;
    const doc = { addEventListener: (_: string, h: typeof handler) => (handler = h), removeEventListener: () => {} } as unknown as Document;
    installTapFeedback(doc);
    handler!({ button: 0, target: el({}) });
    handler!({ button: 0, target: el(null) });
    expect(tap).toHaveBeenCalledTimes(1);
    setTapSounds(false);
    handler!({ button: 0, target: el({}) });
    expect(tap).toHaveBeenCalledTimes(1);
  });
});
