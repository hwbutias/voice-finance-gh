import { describe, expect, it } from "vitest";
import { callIn } from "./calls";

describe("calling by voice", () => {
  it("hears who to call", () => {
    expect(callIn("Call 024 123 4567")).toEqual({ national: "0241234567" });
    expect(callIn("please call +233241234567 now")).toEqual({ national: "0241234567" });
    expect(callIn("Call my mum")).toEqual({ name: "my mum" });
    expect(callIn("Frɛ Ama")).toEqual({ name: "Ama" });
    expect(callIn("ring Kofi Mensah for me")).toEqual({ name: "Kofi Mensah" });
  });
  it("is not a payment or a menu", () => {
    expect(callIn("dial *170#")).toBeNull();
    expect(callIn("phone 20 cedis to Ama")).toBeNull();
    expect(callIn("Send Ama 20 cedis")).toBeNull();
    expect(callIn("call me back")).toBeNull();
  });
});

import { isNewRequest } from "./session";
describe("while a payment waits for yes or no", () => {
  it("a short new request is a request, a short reply is not", () => {
    for (const w of ["buy 1GB data", "my goals", "Call my mum", "check my balance", "Tɔ credit"]) expect(isNewRequest(w)).toBe(true);
    for (const w of ["ok", "hmm", "wait", "not sure", "yes please"]) expect(isNewRequest(w)).toBe(false);
  });
});

import { repeatIn } from "./calls";
describe("same again", () => {
  it("hears a repeat, and who it's for", () => {
    expect(repeatIn("send the same again")).toEqual({ who: null });
    expect(repeatIn("repeat my last payment")).toEqual({ who: null });
    expect(repeatIn("Send Ama the same again")).toEqual({ who: "Ama" });
    expect(repeatIn("send the same to 024 123 4567")).toEqual({ who: "024 123 4567" });
    expect(repeatIn("Send Ama 20 cedis")).toBeNull();
    expect(repeatIn("the same thing happened")).toBeNull();
  });
});
