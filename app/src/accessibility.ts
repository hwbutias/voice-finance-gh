/**
 * Phase 5 accessibility (PRD §21, Conv. PRD ACCESS): adjustable text size and a
 * simplified mode, kept on this device.
 *
 * Text size scales the root font size, so everything sized in rem (text,
 * spacing, buttons) grows with it. It is a percentage of the browser's own
 * setting, so someone who already set a larger default in their phone or
 * browser keeps it and gets more on top.
 */

export const TEXT_SIZES = ["standard", "large", "larger"] as const;
export type TextSize = (typeof TEXT_SIZES)[number];

/** Percent of the browser's default font size (16px → 16, 19, 22px). */
export const TEXT_SCALE: Record<TextSize, number> = { standard: 100, large: 118.75, larger: 137.5 };

type Storage = Pick<globalThis.Storage, "getItem" | "setItem">;
const store = (): Storage | null => (typeof localStorage === "undefined" ? null : localStorage);

export function loadTextSize(storage: Storage | null = store()): TextSize {
  const value = storage?.getItem("textSize");
  return TEXT_SIZES.find((s) => s === value) ?? "standard";
}

export function saveTextSize(size: TextSize, storage: Storage | null = store()): void {
  storage?.setItem("textSize", size);
}

/** Apply to the page: the root font size, as a percentage. */
export function applyTextSize(size: TextSize, root: { style: { fontSize: string } } | null = typeof document === "undefined" ? null : document.documentElement): void {
  if (root) root.style.fontSize = size === "standard" ? "" : `${TEXT_SCALE[size]}%`;
}

export function loadSimpleMode(storage: Storage | null = store()): boolean {
  return storage?.getItem("simpleMode") === "on";
}

export function saveSimpleMode(on: boolean, storage: Storage | null = store()): void {
  storage?.setItem("simpleMode", on ? "on" : "off");
}
