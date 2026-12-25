/** MoMo payments sorted by who was paid, when the message gives no reference. */
import { describe, expect, it } from "vitest";
import { payeeCategory } from "../src/server/insights.js";

describe("a payment's category from the payee's name", () => {
  it("well-known billers, rides, shops, food, health, schools and churches", () => {
    expect(payeeCategory("ECG POWER APP")).toBe("utilities");
    expect(payeeCategory("MultiChoice Ghana DSTV")).toBe("utilities");
    expect(payeeCategory("BOLT TECHNOLOGY")).toBe("transport");
    expect(payeeCategory("GOIL ACHIMOTA")).toBe("transport");
    expect(payeeCategory("SHOPRITE ACCRA MALL")).toBe("shopping");
    expect(payeeCategory("MELCOM LTD")).toBe("shopping");
    expect(payeeCategory("KFC OSU")).toBe("food");
    expect(payeeCategory("ERNEST CHEMIST")).toBe("health");
    expect(payeeCategory("KORLE BU TEACHING HOSPITAL")).toBe("health");
    expect(payeeCategory("ST JOHNS SCHOOL")).toBe("education");
    expect(payeeCategory("ICGC CHRIST TEMPLE")).toBe("giving");
  });
  it("a person's name, or nothing, stays to the usual rules", () => {
    for (const n of ["KOFI BOATENG", "AMA MENSAH", "ESI SHELLEY", "", null]) expect(payeeCategory(n), String(n)).toBeNull();
  });
});
