import { describe, expect, it } from "vitest";
import { receivedIn } from "./check";

describe("did money really come in?", () => {
  it("understands the ways people ask", () => {
    expect(receivedIn("Did Kofi send me 200?")).toEqual({ name: "Kofi", amountMinor: 20000, mistake: false });
    expect(receivedIn("Has Ama sent the money yet")).toEqual({ name: "Ama", amountMinor: null, mistake: false });
    expect(receivedIn("did kofi boateng pay me 50 cedis")).toEqual({ name: "Kofi Boateng", amountMinor: 5000, mistake: false });
    expect(receivedIn("Did I receive 200 from Kofi?")).toEqual({ name: "Kofi", amountMinor: 20000, mistake: false });
    expect(receivedIn("Have I got anything from Esi")).toEqual({ name: "Esi", amountMinor: null, mistake: false });
    expect(receivedIn("Did I receive 50?")).toEqual({ name: null, amountMinor: 5000, mistake: false });
    expect(receivedIn("Did someone send me 300")).toEqual({ name: null, amountMinor: 30000, mistake: false });
    expect(receivedIn("Kofi says he sent me 200 by mistake")).toEqual({ name: "Kofi", amountMinor: 20000, mistake: true });
    expect(receivedIn("Someone says they sent me 500 wrongly, send it back")).toEqual({ name: null, amountMinor: 50000, mistake: true });
    expect(receivedIn("Is the 200 from Kofi real?")).toEqual({ name: "Kofi", amountMinor: 20000, mistake: false });
  });
  it("leaves other requests alone", () => {
    for (const w of ["Send Kofi 200", "Did I send Kofi 200?", "Kofi owes me 50", "What's my balance", "Ama paid me 20", "Did you hear me"]) expect(receivedIn(w), w).toBeNull();
  });
});
