/** Arkesel SMS: request and answers exactly as Arkesel's API description shows them. */
import { describe, expect, it } from "vitest";
import { arkeselSms } from "../src/provider/arkesel.js";
import { liveServicesFromEnv } from "../src/server/live.js";

const fakeFetch = (status: number, body: unknown, seen: Array<{ url: string; init: RequestInit }> = []) =>
  (async (url: string, init: RequestInit) => {
    seen.push({ url, init });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;

describe("Arkesel SMS", () => {
  it("sends to the number without the plus sign, with the key in the api-key header", async () => {
    const seen: Array<{ url: string; init: RequestInit }> = [];
    const sms = arkeselSms({ apiKey: "k", sender: "VoiceFin", fetch: fakeFetch(200, { status: "success", data: [{ recipient: "233244123456", id: "x" }] }, seen) });
    await sms.send("+233244123456", "Your code is 123456.");
    expect(seen[0]!.url).toBe("https://sms.arkesel.com/api/v2/sms/send");
    expect((seen[0]!.init.headers as Record<string, string>)["api-key"]).toBe("k");
    expect(JSON.parse(String(seen[0]!.init.body))).toEqual({ sender: "VoiceFin", message: "Your code is 123456.", recipients: ["233244123456"] });
  });

  it("adds sandbox: true only for the free test send", async () => {
    const seen: Array<{ url: string; init: RequestInit }> = [];
    const sms = arkeselSms({ apiKey: "k", sender: "VoiceFin", fetch: fakeFetch(200, { status: "success", data: [{ recipient: "233244123456", id: "x" }] }, seen) });
    await sms.send("+233244123456", "test", { sandbox: true });
    expect(JSON.parse(String(seen[0]!.init.body))).toEqual({ sender: "VoiceFin", message: "test", recipients: ["233244123456"], sandbox: true });
  });

  it("reports Arkesel's reason when it refuses, and a number it called invalid", async () => {
    await expect(arkeselSms({ apiKey: "k", sender: "VoiceFin", fetch: fakeFetch(402, { status: "error", message: "Insufficient balance or invalid coverage!" }) }).send("+233244123456", "x")).rejects.toThrow(/Insufficient balance/);
    await expect(arkeselSms({ apiKey: "k", sender: "VoiceFin", fetch: fakeFetch(200, { status: "success", data: [{ "invalid numbers": ["233244123456"] }] }) }).send("+233244123456", "x")).rejects.toThrow(/didn't accept this number/);
  });

  it("reads the balance", async () => {
    const sms = arkeselSms({ apiKey: "k", sender: "VoiceFin", fetch: fakeFetch(200, { status: "success", data: { sms_balance: "2003", main_balance: "GHS 20.99" } }) });
    expect(await sms.balance()).toEqual({ sms: "2003", main: "GHS 20.99" });
  });

  it("refuses a sender ID over 11 characters", () => {
    expect(() => arkeselSms({ apiKey: "k", sender: "Voice Finance GH" })).toThrow(/11 characters/);
  });

  it("is used for sign-in codes when its two settings are there, and half a set is reported", async () => {
    expect((await liveServicesFromEnv({ ARKESEL_API_KEY: "k", ARKESEL_SENDER: "VoiceFin" })).sms?.name).toBe("Arkesel SMS");
    const half = await liveServicesFromEnv({ ARKESEL_API_KEY: "k" });
    expect(half.sms).toBeNull();
    expect(half.problems?.join()).toMatch(/ARKESEL_SENDER/);
  });
});
