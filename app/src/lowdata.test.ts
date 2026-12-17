import { describe, expect, it } from "vitest";
import { applyLowData, browserSavesData, loadLowData, NOTICE_CHECK_MS, reuseFor, saveLowData } from "./lowdata";

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

describe("low-data mode (Phase 5)", () => {
  it("follows the browser's Save-Data signal until the person chooses, then keeps their choice", () => {
    expect(browserSavesData({ connection: { saveData: true } })).toBe(true);
    expect(browserSavesData({})).toBe(false);
    expect(browserSavesData(undefined)).toBe(false);

    const s = memory();
    expect(loadLowData(s, false)).toBe(false);
    expect(loadLowData(s, true)).toBe(true);
    saveLowData(false, s);
    expect(loadLowData(s, true)).toBe(false);
    saveLowData(true, s);
    expect(loadLowData(s, false)).toBe(true);
  });

  it("marks the page so the stylesheet drops the downloaded font, and unmarks it", () => {
    const root = { dataset: {} as Record<string, string | undefined> };
    applyLowData(true, root);
    expect(root.dataset.lowData).toBe("on");
    applyLowData(false, root);
    expect("lowData" in root.dataset).toBe(false);
  });

  it("checks notifications far less often", () => {
    expect(NOTICE_CHECK_MS.low / NOTICE_CHECK_MS.normal).toBe(30);
  });

  it("reuses a recent answer only while on, never keeps a failure, and refresh always fetches", async () => {
    let clock = 0;
    let on = true;
    let calls = 0;
    let fail = false;
    const r = reuseFor(
      async () => {
        calls++;
        if (fail) throw new Error("offline");
        return calls;
      },
      1000,
      () => on,
      () => clock,
    );
    expect(await r.load()).toBe(1);
    clock = 999;
    expect(await r.load()).toBe(1); // reused
    expect(calls).toBe(1);
    clock = 1000;
    expect(await r.load()).toBe(2); // too old
    expect(await r.refresh()).toBe(3); // asked for
    on = false;
    expect(await r.load()).toBe(4); // mode off: always fresh
    on = true;
    r.forget();
    expect(r.fetchedAt()).toBeNull();
    fail = true;
    await expect(r.load()).rejects.toThrow("offline");
    expect(r.fetchedAt()).toBeNull();
    fail = false;
    expect(await r.load()).toBe(6);
  });

  it("shares one fetch between callers who ask at the same moment", async () => {
    let calls = 0;
    const r = reuseFor(async () => ++calls, 1000, () => false);
    const [a, b] = await Promise.all([r.load(), r.load()]);
    expect([a, b, calls]).toEqual([1, 1, 1]);
  });
});
