import { describe, expect, it } from "vitest";
import { PHASES } from "../../voice/session";
import { ORB_LOOK } from "./Orb";

describe("the assistant orb's looks", () => {
  it("has a look for every assistant state, and no others", () => {
    expect(Object.keys(ORB_LOOK).sort()).toEqual([...PHASES].sort());
  });

  it("gives the states people must tell apart different colours", () => {
    const glow = (p: keyof typeof ORB_LOOK) => ORB_LOOK[p].glow;
    expect(new Set([glow("ready"), glow("listening"), glow("processing"), glow("clarification"), glow("success"), glow("failure")]).size).toBe(6);
  });

  it("only moves while the assistant is ready or busy, never on a result", () => {
    for (const phase of ["prepared", "authentication", "success", "failure"] as const) expect(ORB_LOOK[phase].motion).toBe("");
  });

  it("uses valid colours", () => {
    for (const look of Object.values(ORB_LOOK)) {
      for (const c of look.core) expect(c).toMatch(/^#[0-9a-f]{6}$/);
      expect(look.glow).toMatch(/^\d{1,3},\d{1,3},\d{1,3}$/);
    }
  });
});
