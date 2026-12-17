import { describe, expect, it } from "vitest";
import { applyTextSize, loadSimpleMode, loadTextSize, saveSimpleMode, saveTextSize, TEXT_SCALE } from "./accessibility";

const memory = () => {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
};

describe("text size", () => {
  it("defaults to standard, remembers a choice and ignores anything unknown", () => {
    const store = memory();
    expect(loadTextSize(store)).toBe("standard");
    saveTextSize("larger", store);
    expect(loadTextSize(store)).toBe("larger");
    store.setItem("textSize", "huge");
    expect(loadTextSize(store)).toBe("standard");
    expect(loadTextSize(null)).toBe("standard");
  });

  it("scales the page from the browser's own size, so a larger browser setting is kept", () => {
    const root = { style: { fontSize: "" } };
    applyTextSize("large", root);
    expect(root.style.fontSize).toBe("118.75%");
    applyTextSize("larger", root);
    expect(root.style.fontSize).toBe("137.5%");
    applyTextSize("standard", root);
    expect(root.style.fontSize).toBe("");
    // Each step is a whole number of pixels at the usual 16px default.
    for (const scale of Object.values(TEXT_SCALE)) expect(Number.isInteger((16 * scale) / 100)).toBe(true);
  });
});

describe("simplified mode", () => {
  it("is off until turned on, and remembered", () => {
    const store = memory();
    expect(loadSimpleMode(store)).toBe(false);
    saveSimpleMode(true, store);
    expect(loadSimpleMode(store)).toBe(true);
    saveSimpleMode(false, store);
    expect(loadSimpleMode(store)).toBe(false);
  });
});
