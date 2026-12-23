import { describe, expect, it } from "vitest";
import { newerBuildLive } from "./update-check";

describe("update check", () => {
  it("offers a refresh only when the live build differs", async () => {
    expect(await newerBuildLive("a", async () => "b")).toBe(true);
    expect(await newerBuildLive("a", async () => "a")).toBe(false);
    // No answer (offline, development server): nothing shown.
    expect(await newerBuildLive("a", async () => null)).toBe(false);
  });
});
