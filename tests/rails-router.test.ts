import { describe, expect, it } from "vitest";
import { SensitiveFlowBlockedError } from "../src/rails/catalog.js";
import { routeExecution } from "../src/rails/router.js";
import type { ApiCapabilities, RouteInput } from "../src/rails/types.js";

const fullApi: ApiCapabilities = { collections: true, disbursements: true, flowIds: ["MTN_SEND_MOMO", "ECG_PAY", "MTN_CHECK_BALANCE"] };
const noApi: ApiCapabilities = { collections: false, disbursements: false, flowIds: [] };
const route = (over: Partial<RouteInput>) => routeExecution({ platform: "android", isOnline: true, flowId: "MTN_SEND_MOMO", apiCapabilities: fullApi, androidUssdEngineOn: true, ...over });

describe("ExecutionRouter: the rail per device and connection", () => {
  it("iOS online with an API: API push", () => {
    expect(route({ platform: "ios" }).rail).toBe("API_PUSH");
  });

  it("web online with an API: API push", () => {
    expect(route({ platform: "web" }).rail).toBe("API_PUSH");
  });

  it("Android online with an API: API push is the default", () => {
    expect(route({ platform: "android" }).rail).toBe("API_PUSH");
  });

  it("Android offline: its own USSD engine, driven to the PIN when the path is known", () => {
    const r = route({ platform: "android", isOnline: false });
    expect(r).toMatchObject({ rail: "ANDROID_USSD", mode: "drive_to_pin", telUrl: "tel:*170%23" });
  });

  it("Android online but no API covers it: USSD", () => {
    expect(route({ platform: "android", apiCapabilities: noApi }).rail).toBe("ANDROID_USSD");
  });

  it("Android with menu filling off: opens the code only", () => {
    expect(route({ platform: "android", isOnline: false, androidUssdEngineOn: false }).mode).toBe("open_only");
  });

  it("Android on a flow whose menu path isn't confirmed: opens the code only, never guesses", () => {
    expect(route({ platform: "android", isOnline: false, flowId: "AT_SEND_MOMO" })).toMatchObject({ rail: "ANDROID_USSD", mode: "open_only", telUrl: "tel:*110%23" });
  });

  it("Telecel's send path is on Telecel's own page, so it can be driven to the PIN", () => {
    expect(route({ platform: "android", isOnline: false, flowId: "TELECEL_SEND_MOMO" })).toMatchObject({ mode: "drive_to_pin", verification: "official" });
  });

  it("a suspended provider is unavailable everywhere (Zeepay: licence reportedly revoked)", () => {
    for (const platform of ["ios", "android", "web"] as const) {
      const r = route({ platform, flowId: "ZEEPAY_SEND", apiCapabilities: { ...fullApi, flowIds: ["ZEEPAY_SEND"] } });
      expect(r).toMatchObject({ rail: "UNAVAILABLE", verification: "suspended" });
      expect(r.reason).toMatch(/licence/);
    }
  });

  it("a code the check couldn't confirm is never offered (Ghana Water *1010#)", () => {
    expect(route({ platform: "android", flowId: "GWL_PAY", apiCapabilities: noApi })).toMatchObject({ rail: "UNAVAILABLE", verification: "not_found" });
    expect(route({ platform: "ios", flowId: "GWL_PAY", apiCapabilities: { ...fullApi, flowIds: ["GWL_PAY"] } }).rail).toBe("API_PUSH");
  });

  it("iOS offline: guided hand-off with an encoded tel: link, never a silent dial", () => {
    const r = route({ platform: "ios", isOnline: false });
    expect(r).toMatchObject({ rail: "GUIDED_HANDOFF", telUrl: "tel:*170%23" });
    expect(r.mode).toBeUndefined();
  });

  it("web offline: guided hand-off", () => {
    expect(route({ platform: "web", isOnline: false }).rail).toBe("GUIDED_HANDOFF");
  });

  it("a send needs both collection and payout from the partner", () => {
    expect(route({ platform: "ios", apiCapabilities: { ...fullApi, disbursements: false } }).rail).toBe("GUIDED_HANDOFF");
  });

  it("a wallet balance never goes to an API (no API reads a person's wallet)", () => {
    expect(route({ platform: "web", flowId: "MTN_CHECK_BALANCE" }).rail).toBe("GUIDED_HANDOFF");
  });

  it("a flow the partner doesn't list isn't sent to it", () => {
    expect(route({ platform: "ios", flowId: "TELECEL_SEND_MOMO" }).rail).toBe("GUIDED_HANDOFF");
  });

  it("a flow with no confirmed code and no API: unavailable, said plainly", () => {
    expect(route({ platform: "android", flowId: "SIM_CHECK" }).rail).toBe("UNAVAILABLE");
  });

  it("every decision says whether the code still needs a live check", () => {
    expect(route({ platform: "ios", isOnline: false }).needsLiveVerify).toBe(true);
  });

  it("blocked flows throw on every platform", () => {
    for (const platform of ["ios", "android", "web"] as const) {
      for (const flowId of ["MTN_CHANGE_PIN", "MTN_RESET_PIN", "MTN_UPGRADE_KYC", "MTN_LINK_BANK_OTP", "ECG_OTP"]) {
        expect(() => route({ platform, flowId })).toThrow(SensitiveFlowBlockedError);
      }
    }
  });

  it("bank flows route like any other: guided on iOS, opened on Android", () => {
    expect(route({ platform: "ios", flowId: "BANK_GCB", isOnline: false })).toMatchObject({ rail: "GUIDED_HANDOFF", telUrl: "tel:*422%23" });
    expect(route({ platform: "android", flowId: "BANK_ABSA" })).toMatchObject({ rail: "ANDROID_USSD", mode: "open_only" });
  });

  it("an unknown flow is an error, not a guess", () => {
    expect(() => route({ flowId: "MTN_SOMETHING" })).toThrow(/Unknown flow/);
  });
});
