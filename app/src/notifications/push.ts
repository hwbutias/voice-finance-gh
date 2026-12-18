/**
 * Web push on this phone (decision 7): alerts while the app is closed. Needs the dev or real
 * API server (it sends them) and a browser with push support. The browser asks permission first.
 */
import type { ApiClient } from "../api/client";

/** In development Vite serves the worker from source; a build ships it as /sw.js. */
const WORKER = import.meta.env.DEV ? "/src/sw.ts" : "/sw.js";

export const pushSupported = () =>
  typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

/** base64url (the server's public key) to the bytes PushManager wants. */
export function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const b64 = base64url.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(base64url.length / 4) * 4, "=");
  const raw = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export type PushResult = { ok: true } | { ok: false; reason: "unsupported" | "denied" | "failed" };

/**
 * Ask permission, subscribe with this server's key and tell the server. Calling it again (e.g.
 * after the language or "hide amounts" changes) updates the same subscription.
 */
export async function turnOnPush(client: ApiClient, language: "en" | "tw", hideAmounts: boolean): Promise<PushResult> {
  if (!pushSupported()) return { ok: false, reason: "unsupported" };
  const permission = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
  if (permission !== "granted") return { ok: false, reason: "denied" };
  try {
    const key = await client.call<{ public_key: string }>("GET", "/push/key");
    if (!key.ok) return { ok: false, reason: "failed" };
    const registration = await navigator.serviceWorker.register(WORKER, { type: "module" });
    await navigator.serviceWorker.ready;
    const subscription =
      (await registration.pushManager.getSubscription()) ??
      (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key.body.public_key) }));
    const json = subscription.toJSON();
    const saved = await client.call("POST", "/push/subscriptions", { endpoint: json.endpoint, keys: json.keys, language, hide_amounts: hideAmounts });
    return saved.ok ? { ok: true } : { ok: false, reason: "failed" };
  } catch {
    return { ok: false, reason: "failed" };
  }
}

/**
 * On opening the app: if this phone already has a subscription, tell the server again (no
 * prompt). The hosted test site's database can reset, and this puts the phone back on it.
 */
export async function refreshPush(client: ApiClient, language: "en" | "tw", hideAmounts: boolean): Promise<void> {
  if (!pushSupported() || Notification.permission !== "granted") return;
  const registration = await navigator.serviceWorker.getRegistration(WORKER).catch(() => undefined);
  const subscription = await registration?.pushManager.getSubscription().catch(() => null);
  if (!subscription) return;
  const json = subscription.toJSON();
  await client.call("POST", "/push/subscriptions", { endpoint: json.endpoint, keys: json.keys, language, hide_amounts: hideAmounts }).catch(() => undefined);
}

/** Stop alerts on this phone: at the browser and on the server. */
export async function turnOffPush(client: ApiClient): Promise<void> {
  if (!pushSupported()) return;
  const registration = await navigator.serviceWorker.getRegistration(WORKER).catch(() => undefined);
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  await client.call("DELETE", "/push/subscriptions", { endpoint: subscription.endpoint }).catch(() => undefined);
  await subscription.unsubscribe().catch(() => undefined);
}
