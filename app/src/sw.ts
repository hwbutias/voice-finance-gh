/**
 * Service worker for web push (decision 7): shows an alert when a notice arrives while the app
 * is closed, and opens the right screen when it's tapped. It only ever shows what the server
 * sent; with amounts hidden, the server sends none. It does nothing else (no caching).
 */
import { noticeText } from "./notifications/text";
import type { Notice } from "./notifications/store";

/** The parts of the service-worker scope used here (the DOM types in this project don't include them). */
type Scope = {
  registration: { showNotification(title: string, options: { body: string; tag: string; icon?: string; data?: unknown }): Promise<void> };
  clients: {
    matchAll(o: { type: "window"; includeUncontrolled: boolean }): Promise<Array<{ visibilityState: string; url: string; focus(): Promise<unknown>; navigate?(url: string): Promise<unknown> }>>;
    openWindow(url: string): Promise<unknown>;
  };
  addEventListener(type: "push", fn: (e: { data: { json(): unknown } | null; waitUntil(p: Promise<unknown>): void }) => void): void;
  addEventListener(type: "notificationclick", fn: (e: { notification: { close(): void; data?: unknown }; waitUntil(p: Promise<unknown>): void }) => void): void;
  addEventListener(type: "install" | "activate", fn: (e: { waitUntil(p: Promise<unknown>): void }) => void): void;
  skipWaiting(): Promise<void>;
};
const sw = self as unknown as Scope & { clients: Scope["clients"] & { claim(): Promise<void> } };

type Payload = { id: string; kind: Notice["kind"]; data: Notice["data"]; language: "en" | "tw"; hide_amounts: boolean };

/** Where tapping the alert goes: the payment it's about, else the notifications list. */
export function openUrl(p: Pick<Payload, "data"> & { kind?: Payload["kind"] }): string {
  // A money reminder opens the chat with its request typed in (the person still confirms and approves).
  if (p.kind === "money_reminder") return p.data.request ? `/?data=api&ask=${encodeURIComponent(p.data.request)}` : "/?data=api";
  return p.data.transaction_id ? `/?data=api&payment=${encodeURIComponent(p.data.transaction_id)}` : "/?data=api&screen=notifications";
}

/**
 * With amounts hidden the server sends none; a placeholder lets the wording say "Money" where the
 * amount would go (noticeText never shows it when hiding).
 */
export function noticeFrom(p: Payload): Notice {
  const data = p.hide_amounts && p.data.amount_minor === undefined && AMOUNT_KINDS.has(p.kind) ? { ...p.data, amount_minor: 0 } : p.data;
  return { id: p.id, kind: p.kind, data, createdAt: "", read: false };
}
/** Notices whose wording includes an amount. */
const AMOUNT_KINDS = new Set<string>(["payment_succeeded", "payment_failed", "payment_delayed", "payment_reversed", "money_received", "rule_moved", "rule_failed", "rule_ready"]);

sw.addEventListener("install", (e) => e.waitUntil(sw.skipWaiting()));
sw.addEventListener("activate", (e) => e.waitUntil(sw.clients.claim()));

sw.addEventListener("push", (e) => {
  const p = e.data?.json() as Payload | undefined;
  if (!p?.kind) return;
  e.waitUntil(
    (async () => {
      // The app is open and on screen: it shows the notice itself.
      const windows = await sw.clients.matchAll({ type: "window", includeUncontrolled: true });
      if (windows.some((w) => w.visibilityState === "visible")) return;
      const text = noticeText(noticeFrom(p), p.language !== "tw", p.hide_amounts);
      await sw.registration.showNotification(text.title, { body: text.body, tag: p.id, icon: "/icon-192.png", data: { url: openUrl(p) } });
    })(),
  );
});

sw.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = (e.notification.data as { url?: string } | undefined)?.url ?? "/";
  e.waitUntil(
    (async () => {
      const windows = await sw.clients.matchAll({ type: "window", includeUncontrolled: true });
      const open = windows[0];
      if (open?.navigate) {
        await open.navigate(url);
        return open.focus();
      }
      return sw.clients.openWindow(url);
    })(),
  );
});
