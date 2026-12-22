import { describe, expect, it } from "vitest";
import { isEcho } from "./session";

describe("talking over the assistant", () => {
  const saying = "Please confirm: send 20 Ghana cedis to 024 123 4567, with your MTN MoMo. Say yes or no.";
  it("ignores the app's own voice heard back by the microphone", () => {
    expect(isEcho("send 20 ghana cedis to", saying)).toBe(true);
    expect(isEcho("with your MTN MoMo say yes", saying)).toBe(true);
    expect(isEcho("", saying)).toBe(true);
  });
  it("hears a real interruption", () => {
    expect(isEcho("no make it 50", saying)).toBe(false);
    expect(isEcho("stop", saying)).toBe(false);
    expect(isEcho("yes", saying)).toBe(false);
    expect(isEcho("buy airtime instead", saying)).toBe(false);
  });
});
