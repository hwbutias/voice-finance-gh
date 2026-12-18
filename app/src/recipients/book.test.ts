import { describe, expect, it } from "vitest";
import { matchSavedByName, namesAgree, nicknameKey, RecipientBook, recencyOf } from "./book";

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};
const AMA = { phoneE164: "+233558800487", national: "0558800487", registeredName: "Ama Mensah", network: "MTN" };
const KOFI = { phoneE164: "+233241112233", national: "0241112233", registeredName: "Kofi Asante", network: "MTN" };

describe("recipient book (REC-06)", () => {
  it("saves with a nickname and favourite, finds by nickname, keeps it on the device", () => {
    const storage = memory();
    const book = new RecipientBook(storage);
    expect(book.save({ ...AMA, nickname: "Mummy", favourite: true })).toMatchObject({ ok: true });
    expect(book.save({ ...KOFI, nickname: "Landlord" })).toMatchObject({ ok: true });
    expect(book.byNickname("mummy")?.registeredName).toBe("Ama Mensah");
    expect(book.byNickname("my landlord")?.registeredName).toBe("Kofi Asante");
    expect(book.save({ ...AMA })).toEqual({ ok: false, error: "already_saved" });
    expect(book.save({ ...AMA, phoneE164: "+233200000000", nickname: "my mummy" })).toEqual({ ok: false, error: "nickname_taken" });
    // Favourites first.
    expect(book.saved().map((r) => r.nickname)).toEqual(["Mummy", "Landlord"]);
    expect(new RecipientBook(storage).saved()).toHaveLength(2);
  });

  it("renames, favourites and removes", () => {
    const book = new RecipientBook(memory());
    const saved = book.save(KOFI);
    if (!saved.ok) throw new Error();
    book.update(saved.recipient.id, { nickname: "Kofi Brother", favourite: true });
    expect(book.saved()[0]).toMatchObject({ nickname: "Kofi Brother", favourite: true });
    book.update(saved.recipient.id, { nickname: "" });
    expect(book.saved()[0]!.nickname).toBeNull();
    book.remove(saved.recipient.id);
    expect(book.saved()).toEqual([]);
  });

  it("keeps recent recipients, newest first, one per number; knows who was paid yesterday", () => {
    let now = new Date("2026-12-15T09:00:00Z");
    const book = new RecipientBook(memory(), () => now);
    book.recordPayment(AMA);
    now = new Date("2026-12-15T18:00:00Z");
    book.recordPayment(KOFI);
    now = new Date("2026-12-16T08:00:00Z");
    book.recordPayment(KOFI);
    expect(book.recent().map((r) => r.registeredName)).toEqual(["Kofi Asante", "Ama Mensah"]);
    expect(book.paidYesterday().map((r) => r.registeredName)).toEqual(["Ama Mensah"]);
  });
});

describe("words", () => {
  it("recognises 'the person I paid yesterday' and 'my last recipient'", () => {
    expect(recencyOf("the person I paid yesterday")).toEqual({ yesterday: true });
    expect(recencyOf("my last recipient")).toEqual({ yesterday: false });
    expect(recencyOf("Ama")).toBeNull();
  });
  it("checks names agree (REC-08)", () => {
    expect(namesAgree("Ama", "Ama Mensah")).toBe(true);
    expect(namesAgree("Yaw Darko", "Kwabena Ofori")).toBe(false);
    expect(nicknameKey("  My  Landlord ")).toBe("landlord");
    expect(matchSavedByName("kofi", [{ ...KOFI, id: "x", nickname: null, favourite: false, savedAt: "" }])).toHaveLength(1);
  });
});

describe("saved bank accounts (REC-07)", () => {
  const mem = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  };
  const GCB = { bankCode: "gcb", accountNumber: "1021300040506", registeredName: "Kwame Boateng" };

  it("saves once, finds by nickname with or without 'account', renames, favourites and removes", () => {
    const storage = mem();
    const book = new RecipientBook(storage);
    const saved = book.saveBank({ ...GCB, nickname: "Rent account" });
    expect(saved.ok).toBe(true);
    expect(book.saveBank(GCB)).toEqual({ ok: false, error: "already_saved" });
    for (const words of ["rent account", "my rent", "Rent's account", "my rent bank account"]) expect(book.bankByNickname(words)?.accountNumber).toBe("1021300040506");
    expect(book.bankByNickname("school fees")).toBeNull();
    const id = book.banks()[0]!.id;
    expect(book.updateBank(id, { nickname: "Landlord", favourite: true })).toEqual({ ok: true });
    expect(new RecipientBook(storage).banks()[0]).toMatchObject({ nickname: "Landlord", favourite: true }); // kept on the device
    book.removeBank(id);
    expect(book.banks()).toEqual([]);
  });

  it("reads lists saved before bank accounts existed", () => {
    const storage = mem();
    storage.setItem("recipients", JSON.stringify({ saved: [], recent: [] }));
    expect(new RecipientBook(storage).banks()).toEqual([]);
  });
});
