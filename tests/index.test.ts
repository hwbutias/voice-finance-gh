import { describe, expect, it } from "vitest";
import { CORE_PRINCIPLE } from "../src/index.js";

describe("project setup", () => {
  it("runs tests and imports from src", () => {
    expect(CORE_PRINCIPLE).toBe("Voice replaces navigation, not authentication.");
  });
});
