/** Notices name both accounts so the user can tell them apart, never with a full number. */
import { describe, expect, it } from "vitest";
import { tellApart } from "../src/notifications.js";

describe("tellApart", () => {
  it("adds the masked numbers when both sides have the same name", () => {
    expect(tellApart({ name: "MTN MoMo", masked: "024 ••• 1250" }, { name: "mtn momo ", masked: "024 ••• 0101" })).toEqual({
      account_name: "MTN MoMo (024 ••• 1250)",
      counterparty: "mtn momo  (024 ••• 0101)",
    });
  });

  it("leaves different names alone", () => {
    expect(tellApart({ name: "MTN MoMo", masked: "024 ••• 1250" }, { name: "Ama Mensah", masked: "055 ••• 0487" })).toEqual({ account_name: "MTN MoMo", counterparty: "Ama Mensah" });
  });

  it("adds nothing when a number is missing or the numbers match", () => {
    expect(tellApart({ name: "GCB", masked: "••• 1234" }, { name: "GCB", masked: null })).toEqual({ account_name: "GCB", counterparty: "GCB" });
    expect(tellApart({ name: "A", masked: "024 ••• 1250" }, { name: "A", masked: "024 ••• 1250" })).toEqual({ account_name: "A", counterparty: "A" });
    expect(tellApart({ name: null, masked: "x" }, { name: null, masked: "y" })).toEqual({ account_name: null, counterparty: null });
  });
});
