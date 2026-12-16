import { describe, expect, it } from "vitest";
import { LocalAccountsStore, maskNumber } from "./store";

const memory = () => {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
};

describe("in-browser accounts (ACC-001)", () => {
  it("adds an account only after the provider prompt is approved", async () => {
    const store = new LocalAccountsStore(memory());
    await store.load();
    expect(store.getState().accounts).toHaveLength(4);
    await store.startLink("eco-bank", "1441 0001 2345");
    expect(store.getState().pending).toMatchObject({ status: "waiting", masked: "••• 2345", providerName: "Ecobank" });
    await store.checkLink();
    expect(store.getState().error).toMatch(/Still waiting/);
    await store.answerLinkDemo("approve");
    expect(store.getState().pending?.status).toBe("approved");
    await store.finishLink("School fees");
    expect(store.getState().notice).toEqual({ kind: "added", name: "School fees" });
    expect(store.getState().accounts.at(-1)).toMatchObject({ id: "ecobank-current", name: "School fees", status: "connected" });
    expect((await store.balances()).map((b) => b.displayName)).toContain("School fees");
  });

  it("a declined prompt connects nothing; an unknown number is refused", async () => {
    const store = new LocalAccountsStore(memory());
    await store.startLink("eco-bank", "9999 9999 9999");
    expect(store.getState().error).toMatch(/No Ecobank account/);
    await store.startLink("eco-bank", "1441 0001 2345");
    await store.answerLinkDemo("decline");
    await store.finishLink();
    expect(store.getState().pending).toBeNull();
    expect(store.getState().accounts.some((a) => a.id === "ecobank-current")).toBe(false);
  });

  it("names, default, expiry, reconnect and disconnect", async () => {
    const storage = memory();
    const store = new LocalAccountsStore(storage);
    await store.load();
    await store.rename("mtn-momo-main", "Chop money");
    await store.makeDefault("mtn-momo-main");
    expect(store.getState().accounts[0]).toMatchObject({ name: "Chop money", isDefault: true });

    await store.expireDemo("at-money-main");
    await store.makeDefault("at-money-main");
    expect(store.getState().error).toMatch(/Reconnect/);
    await store.reconnect("at-money-main");
    await store.answerLinkDemo("approve");
    await store.finishLink();
    expect(store.getState().notice).toEqual({ kind: "reconnected", name: "AT Money" });

    await store.disconnect("mtn-momo-main");
    const mtn = store.getState().accounts[0]!;
    expect(mtn).toMatchObject({ status: "revoked", isDefault: false });
    expect((await store.balances()).some((b) => b.accountId === "mtn-momo-main")).toBe(false);

    // Kept in this browser.
    const again = new LocalAccountsStore(storage);
    await again.load();
    expect(again.getState().accounts[0]).toMatchObject({ name: "Chop money", status: "revoked" });
  });

  it("masks numbers the same way as the server", () => {
    expect(maskNumber("0244001250")).toBe("024 ••• 1250");
    expect(maskNumber("1441 0001 2345")).toBe("••• 2345");
  });
});

describe("personal and business accounts in the browser (ACC-10)", () => {
  it("marks an account for business, remembered on this device", async () => {
    const storage = memory();
    const store = new LocalAccountsStore(storage);
    await store.load();
    expect(store.getState().accounts.every((a) => a.purpose === "personal")).toBe(true);
    await store.setPurpose("mtn-momo-main", "business");
    expect(store.getState().accounts.find((a) => a.id === "mtn-momo-main")?.purpose).toBe("business");
    const again = new LocalAccountsStore(storage);
    await again.load();
    expect(again.getState().accounts.filter((a) => a.purpose === "business").map((a) => a.id)).toEqual(["mtn-momo-main"]);
    await again.setPurpose("mtn-momo-main", "personal");
    expect(again.getState().accounts.every((a) => a.purpose === "personal")).toBe(true);
  });
});
