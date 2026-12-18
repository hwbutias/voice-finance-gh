/** PRD: redact sensitive data before any external AI call. */
import { describe, expect, it } from "vitest";
import type { InterpretInput, Interpreter } from "../src/server/assistant.js";
import { redactNumbers, withRedaction } from "../src/server/redact.js";

describe("redactNumbers", () => {
  it("hides phone numbers in the ways people write them, and keeps amounts", () => {
    for (const phone of ["0244123456", "024 412 3456", "024-412-3456", "+233244123456", "233 24 412 3456"]) {
      const r = redactNumbers(`Send 50 cedis to ${phone} now`);
      expect(r.text).toBe("Send 50 cedis to [NUMBER_1] now");
      expect(r.restore("[NUMBER_1]")).toBe(phone);
    }
  });
  it("does not join an amount to the phone number after it", () => {
    expect(redactNumbers("send 50 0244123456").text).toBe("send 50 [NUMBER_1]");
    expect(redactNumbers("Fa sidi 200 kɔma 0551234567").text).toBe("Fa sidi 200 kɔma [NUMBER_1]");
  });
  it("hides account and meter numbers but keeps amounts up to 6 digits", () => {
    const r = redactNumbers("Pay ECG meter 01234567890 120 cedis from account 1441000123456, keep 100000");
    expect(r.text).toBe("Pay ECG meter [NUMBER_1] 120 cedis from account [NUMBER_2], keep 100000");
    expect(r.restore({ a: ["x [NUMBER_2]", "NUMBER_1"], n: 5, z: null })).toEqual({ a: ["x 1441000123456", "01234567890"], n: 5, z: null });
  });
  it("leaves stand-ins it never made", () => expect(redactNumbers("hi").restore("[NUMBER_3]")).toBe("[NUMBER_3]"));
});

describe("withRedaction", () => {
  it("the wrapped interpreter only sees stand-ins, and the draft gets the real numbers", async () => {
    const seen: InterpretInput[] = [];
    const inner: Interpreter = {
      kind: "ai",
      interpret: async (input) => {
        seen.push(input);
        return { ok: true, proposal: { recipient: { type: "phone_number", phone_number: "[NUMBER_1]" } } };
      },
    };
    const out = await withRedaction(inner).interpret({ text: "Send 20 to 024 412 3456", accounts: [] });
    expect(seen[0]!.text).toBe("Send 20 to [NUMBER_1]");
    expect(out).toEqual({ ok: true, proposal: { recipient: { type: "phone_number", phone_number: "024 412 3456" } } });
  });
});
