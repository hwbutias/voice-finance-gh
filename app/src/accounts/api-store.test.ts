import { describe, expect, it } from "vitest";
import { ApiClient, type Fetch } from "../api/client";
import { ApiAccountsStore } from "./api-store";

describe("server accounts store", () => {
  it("a good load clears the error from a load made before this phone signed in", async () => {
    let signedIn = false;
    const fetchFn: Fetch = async () =>
      signedIn
        ? new Response(JSON.stringify({ accounts: [], providers: [{ id: "mtn-momo-sandbox", name: "MTN MoMo (sandbox)", kind: "momo" }] }), { status: 200 })
        : new Response(JSON.stringify({ error: "unauthenticated", message: "Sign in first." }), { status: 401 });
    const store = new ApiAccountsStore(new ApiClient("http://test", {}, fetchFn));
    await store.load();
    expect(store.getState().error).toBe("Sign in first.");
    signedIn = true;
    await store.load();
    expect(store.getState().error).toBeNull();
    expect(store.getState().providers.map((p) => p.name)).toEqual(["MTN MoMo (sandbox)"]);
  });
});
