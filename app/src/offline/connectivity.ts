/**
 * Phase 5: is this device online? (PRD §21: clear connectivity indicators.)
 *
 * Follows the browser's own online/offline signal. "Online" means the device
 * has a network, not that every provider is answering: a provider that's down
 * still shows as "provider not answering" where it matters.
 *
 * withConnectivity() wraps the payment gateway so that, while offline, no
 * payment is quoted, confirmed or sent, in the in-browser demo too. Payments
 * always need the provider; offline the app only keeps drafts.
 */

import type { PaymentGateway } from "../voice/gateway";

type Target = Pick<Window, "addEventListener" | "removeEventListener">;

export class Connectivity {
  private online: boolean;
  private readonly listeners = new Set<() => void>();

  constructor(
    initial: boolean = typeof navigator === "undefined" ? true : navigator.onLine,
    target: Target | null = typeof window === "undefined" ? null : window,
  ) {
    this.online = initial;
    target?.addEventListener("online", () => this.set(true));
    target?.addEventListener("offline", () => this.set(false));
  }

  set(online: boolean): void {
    if (online === this.online) return;
    this.online = online;
    for (const l of this.listeners) l();
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  getState = (): boolean => this.online;
}

/** The same object, except that the named methods answer `refusal` (without calling through) while offline. */
export function refuseOffline<T extends object>(target: T, methods: readonly string[], isOnline: () => boolean, refusal: () => unknown): T {
  return new Proxy(target, {
    get(t, prop, receiver) {
      const value = Reflect.get(t, prop, receiver) as unknown;
      if (typeof value !== "function") return value;
      const fn = value as (...a: unknown[]) => unknown;
      if (typeof prop === "string" && methods.includes(prop)) return (...args: unknown[]) => (isOnline() ? fn.apply(t, args) : Promise.resolve(refusal()));
      return fn.bind(t);
    },
  });
}

/** The payment gateway, refusing to quote, confirm or send while offline. */
export function withConnectivity(gateway: PaymentGateway, isOnline: () => boolean): PaymentGateway {
  return refuseOffline(gateway, ["prepare", "changeAmount", "confirmAndAuthorise", "submit"], isOnline, () => ({ ok: false, reason: "offline" }));
}

/** Bills and cash backends answer { ok, error, message }: the same refusal in their words. */
export const OFFLINE_ANSWER = { ok: false as const, error: "offline", message: "You're offline, so nothing was sent. Payments need a connection to your provider." };
export const PAYMENT_STEPS = ["prepare", "confirm", "submit"] as const;
