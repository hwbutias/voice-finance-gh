import { describe, expect, it } from "vitest";
import { servicesFor } from "./network-services";
import { cleanName } from "../onboarding/flow";

describe("what each network's menu does", () => {
  it("uses the same codes as the chat, and marks where each comes from", () => {
    const mtn = Object.fromEntries(servicesFor("mtn").map((s) => [s.id, s]));
    expect(mtn.send).toMatchObject({ code: "*170#", source: "official" });
    expect(mtn.loan?.steps.en).toContain("Financial Services");
    expect(mtn.airtime).toMatchObject({ code: "*124#", source: "owner" });
    const telecel = Object.fromEntries(servicesFor("telecel").map((s) => [s.id, s]));
    expect(telecel.send).toMatchObject({ code: "*110#", source: "official" });
    expect(telecel.loan?.code).toBeNull();
    expect(telecel.airtime).toMatchObject({ code: "*124#", source: "owner" });
    const at = Object.fromEntries(servicesFor("at").map((s) => [s.id, s]));
    expect(at.send).toMatchObject({ code: "*110#", source: "menu" });
    expect(at.airtime).toMatchObject({ code: "*504#", source: "official" });
    expect(at.data?.code).toBe("*111#");
  });
});

describe("names", () => {
  it("letters, spaces, apostrophes and hyphens, up to 40", () => {
    expect(cleanName("  Ama  ")).toBe("Ama");
    expect(cleanName("Kwame Nkrumah-Mensah")).toBe("Kwame Nkrumah-Mensah");
    expect(cleanName("Ɔbaa Yaa")).toBe("Ɔbaa Yaa");
    expect(cleanName("")).toBeNull();
    expect(cleanName("0244123456")).toBeNull();
    expect(cleanName("<script>")).toBeNull();
  });
});
