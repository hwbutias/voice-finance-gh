import { describe, expect, it } from "vitest";
import { debtIn, findDebt, type Debt } from "./debts";

describe("debts from the chat", () => {
  it("writes down who owes me, and whom I owe (English, Pidgin-ish and Twi)", () => {
    expect(debtIn("Ama owes me 50")).toEqual({ create: { name: "Ama", direction: "owed_to_me", amountMinor: 5000 } });
    expect(debtIn("Kofi Mensah is owing me 120 cedis.")).toEqual({ create: { name: "Kofi Mensah", direction: "owed_to_me", amountMinor: 12000 } });
    expect(debtIn("I lent Esi GH₵30")).toEqual({ create: { name: "Esi", direction: "owed_to_me", amountMinor: 3000 } });
    expect(debtIn("I lent 25.50 to Yaw")).toEqual({ create: { name: "Yaw", direction: "owed_to_me", amountMinor: 2550 } });
    expect(debtIn("Abena borrowed 40 from me")).toEqual({ create: { name: "Abena", direction: "owed_to_me", amountMinor: 4000 } });
    expect(debtIn("Ama de me ka 50")).toEqual({ create: { name: "Ama", direction: "owed_to_me", amountMinor: 5000 } });
    expect(debtIn("I owe Kofi 20")).toEqual({ create: { name: "Kofi", direction: "i_owe", amountMinor: 2000 } });
    expect(debtIn("I'm owing my friend Kwame 15")).toEqual({ create: { name: "Kwame", direction: "i_owe", amountMinor: 1500 } });
    expect(debtIn("I borrowed 100 from Akosua")).toEqual({ create: { name: "Akosua", direction: "i_owe", amountMinor: 10000 } });
    expect(debtIn("Mede Kofi ka 20")).toEqual({ create: { name: "Kofi", direction: "i_owe", amountMinor: 2000 } });
  });

  it("payments back: an amount, or all of it", () => {
    expect(debtIn("Ama paid me 20")).toEqual({ pay: { name: "Ama", direction: "owed_to_me", amountMinor: 2000 } });
    expect(debtIn("Ama paid me back 20")).toEqual({ pay: { name: "Ama", direction: "owed_to_me", amountMinor: 2000 } });
    expect(debtIn("Ama has paid me back")).toEqual({ pay: { name: "Ama", direction: "owed_to_me", amountMinor: null } });
    expect(debtIn("I paid Kofi back 10")).toEqual({ pay: { name: "Kofi", direction: "i_owe", amountMinor: 1000 } });
    expect(debtIn("I paid Kofi 10 back")).toEqual({ pay: { name: "Kofi", direction: "i_owe", amountMinor: 1000 } });
    expect(debtIn("I've paid back Kofi")).toEqual({ pay: { name: "Kofi", direction: "i_owe", amountMinor: null } });
  });

  it("lists and forgets", () => {
    expect(debtIn("Who owes me?")).toEqual({ list: "owed_to_me" });
    expect(debtIn("who do I owe")).toEqual({ list: "i_owe" });
    expect(debtIn("my debts")).toEqual({ list: "all" });
    expect(debtIn("Forget Ama's debt")).toEqual({ remove: "Ama" });
    expect(debtIn("delete what I owe Kofi")).toEqual({ remove: "Kofi" });
  });

  it("leaves everything else alone: sending money, gifts, other chat", () => {
    for (const w of ["Send Ama 50", "Pay Kofi 20", "I gave Ama 50", "I paid Kofi 20", "Send 50 to 0244123456", "How much did I spend?", "I owe you one", "Save 500 for rent", "Who are you?", "MTN owes me 5"])
      expect(debtIn(w), w).toBeNull();
  });

  it("finds the right person's record, and never guesses between two", () => {
    const d = (id: string, name: string, direction: Debt["direction"] = "owed_to_me") => ({ id, name, direction, amount_minor: 100, paid_minor: 0, created_at: "", settled_at: null });
    const open = [d("1", "Ama Mensah"), d("2", "Kofi"), d("3", "Kofi", "i_owe")];
    expect(findDebt(open, "Ama")?.id).toBe("1");
    expect(findDebt(open, "kofi", "i_owe")?.id).toBe("3");
    expect(findDebt(open, "Kofi")).toBeNull(); // two Kofis: which one?
    expect(findDebt([...open, d("4", "Ama Owusu")], "Ama")).toBeNull();
  });
});
