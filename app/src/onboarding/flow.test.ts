/** Onboarding rules: demo sign-in code, phone check, step order, contacts choice. */
import { describe, expect, it } from "vitest";
import { VoiceSession } from "../voice/session";
import { checkCode, CODE_TTL_MS, deleteLocalData, issueCode, MAX_ATTEMPTS, nextStep, parsePhone, previousStep, STEPS } from "./flow";

const phone = parsePhone("024 412 3456")!;

describe("phone number", () => {
  it("accepts Ghana mobile numbers in common forms and rejects others", () => {
    expect(phone.e164).toBe("+233244123456");
    expect(parsePhone("+233 24 412 3456")?.e164).toBe("+233244123456");
    for (const bad of ["12345", "0244", "not a number", ""]) expect(parsePhone(bad)).toBeNull();
  });
});

describe("sign-in code (demo)", () => {
  it("is six digits for the number given", () => {
    const pending = issueCode(phone, 0, () => 0.0421);
    expect(pending).toEqual({ code: "042100", phone: "+233244123456", sentAt: 0, attempts: 0 });
  });

  it("accepts the right code (spaces ignored) and counts wrong tries", () => {
    const pending = issueCode(phone, 0, () => 0.5);
    const wrong = checkCode(pending, "111111", 1000);
    expect(wrong.result).toBe("wrong");
    expect(checkCode(wrong.pending, "500 000", 2000).result).toBe("ok");
  });

  it("expires, and locks after too many tries", () => {
    const pending = issueCode(phone, 0, () => 0.5);
    expect(checkCode(pending, "500000", CODE_TTL_MS + 1).result).toBe("expired");
    let p = pending;
    for (let i = 0; i < MAX_ATTEMPTS; i++) p = checkCode(p, "000000", 1).pending;
    expect(checkCode(p, "500000", 1).result).toBe("too_many_attempts");
  });
});

describe("steps", () => {
  it("go in the PRD's order, and back from 'mode' returns to the phone number", () => {
    expect(STEPS).toEqual(["welcome", "language", "phone", "code", "mode", "privacy", "permissions", "done"]);
    expect(nextStep("code")).toBe("mode");
    expect(previousStep("mode")).toBe("phone");
    expect(previousStep("privacy")).toBe("mode");
    expect(nextStep("done")).toBe("done");
  });
});

describe("contacts choice (AUTH-09)", () => {
  it("without contact access, a name isn't looked up; a number still works", async () => {
    const s = new VoiceSession({ delay: async () => {}, contactsAllowed: false });
    await s.start("send-ama");
    await s.chooseAccount("telecel-cash-main");
    const last = s.getState().messages.at(-1);
    expect(last).toEqual({ from: "assistant", message: { kind: "contacts_off", name: "Ama" } });
    expect(s.getState().phase).toBe("ready");

    await s.start("unsaved-number");
    await s.chooseAccount("telecel-cash-main");
    expect(s.getState().phase).toBe("prepared");
  });
});

describe("deleting data on this device", () => {
  it("removes personal data and keeps theme and language", () => {
    const data = new Map([["onboarding", "x"], ["voiceConsent", "x"], ["voiceReplies", "x"], ["accountsLocal", "x"], ["session", "x"], ["theme", "dark"], ["lang", "tw"]]);
    deleteLocalData({ removeItem: (k: string) => void data.delete(k) });
    expect([...data.keys()]).toEqual(["theme", "lang"]);
  });
});
