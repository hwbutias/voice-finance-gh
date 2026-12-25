import { describe, expect, it } from "vitest";
import { onIphoneSafari } from "./IphoneHint";

const nav = (userAgent: string, extra: Partial<{ standalone: boolean; maxTouchPoints: number }> = {}) => ({ userAgent, maxTouchPoints: 5, ...extra }) as unknown as Navigator;
const SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";

describe("the iPhone Home Screen tip", () => {
  it("only in Safari on an iPhone, and not once added to the Home Screen", () => {
    expect(onIphoneSafari(nav(SAFARI))).toBe(true);
    expect(onIphoneSafari(nav(SAFARI, { standalone: true }))).toBe(false);
    expect(onIphoneSafari(nav(SAFARI.replace("Version/18.1", "CriOS/131.0")))).toBe(false); // Chrome on iPhone can't add it
    expect(onIphoneSafari(nav("Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36"))).toBe(false);
  });
});
