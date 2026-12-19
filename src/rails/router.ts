/**
 * ExecutionRouter: one decision per request, the same on every device.
 *
 * 1. API_PUSH when online and a connected partner covers the flow (the default on iOS, web and
 *    online Android). The person approves on their network's own prompt.
 * 2. ANDROID_USSD on Android: offline, or when no API covers it. Drives the menu up to the PIN
 *    when the path is known and the engine is on; otherwise opens the code for the person.
 * 3. GUIDED_HANDOFF on iOS and web: a percent-encoded tel: link and step-by-step copy help.
 *    iOS and browsers can't dial USSD silently or read its screens, and this never pretends to.
 */
import { dialableCode, requireFlow, telUrl } from "./catalog.js";
import type { ApiCapabilities, RouteDecision, RouteInput, UssdFlow } from "./types.js";

/** Whether the connected partner can run this flow end to end. */
export function apiCovers(flow: UssdFlow, api: ApiCapabilities): boolean {
  if (!api.flowIds.includes(flow.flowId)) return false;
  switch (flow.apiNeed) {
    case "none":
      return false; // e.g. a wallet balance: no API reads a person's wallet
    case "collection":
      return api.collections;
    case "collection_then_disbursement":
      // A person-to-person send is a collection from the sender and a payout from our own balance.
      return api.collections && api.disbursements;
  }
}

export function routeExecution(input: RouteInput): RouteDecision {
  const flow = requireFlow(input.flowId); // throws SensitiveFlowBlockedError for blocked flows
  const base = { flowId: flow.flowId, needsLiveVerify: flow.needsLiveVerify, verification: flow.verification.status };

  if (flow.suspended) return { ...base, rail: "UNAVAILABLE", reason: `Not offered for now: ${flow.suspended.reason}` };

  if (input.isOnline && apiCovers(flow, input.apiCapabilities)) {
    return { ...base, rail: "API_PUSH", reason: "Online and the connected partner covers this flow." };
  }

  const code = dialableCode(flow);
  if (code === null) {
    return { ...base, rail: "UNAVAILABLE", reason: input.isOnline ? "No partner covers this flow and there is no confirmed USSD code." : "Offline and there is no confirmed USSD code." };
  }

  const tel = telUrl(code);
  if (input.platform === "android") {
    const canDrive = input.androidUssdEngineOn === true && flow.steps.length > 0;
    return {
      ...base,
      rail: "ANDROID_USSD",
      mode: canDrive ? "drive_to_pin" : "open_only",
      telUrl: tel,
      reason: canDrive
        ? "Android: the app goes through the menu and stops at the PIN."
        : input.androidUssdEngineOn
          ? "Android: the menu path isn't confirmed, so the app opens the code and the person goes through it."
          : "Android: menu filling is off, so the app opens the code and the person goes through it.",
    };
  }

  return {
    ...base,
    rail: "GUIDED_HANDOFF",
    telUrl: tel,
    reason:
      input.platform === "ios"
        ? "iOS can't dial USSD for an app: the phone's call screen opens with the code, and the steps are shown to copy."
        : "A browser can't dial USSD: on a phone the link opens the call screen; on a computer the code and steps are shown.",
  };
}
