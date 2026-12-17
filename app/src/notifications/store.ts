/**
 * Notifications (§41): the bell's unread count and the Notifications screen.
 *
 *  - ApiNotifications: stored by the dev API server, which creates them when a
 *    payment finishes or is delayed, money arrives, or a rule acts.
 *  - LocalNotifications: the in-browser demo. A few labelled demo notices, plus
 *    what the demo automation does on this device (push()).
 *
 * Optional device alerts (the browser's own notifications) are in device.ts.
 */

import type { NotificationData, NotificationKind } from "../../../src/notifications.js";
import { ApiClient } from "../api/client";

export type Notice = { id: string; kind: NotificationKind; data: NotificationData; createdAt: string; read: boolean; demo?: true };

/** A service notice from the team (ADMIN-001): written by staff, published by a second person. */
export type ServiceNotice = { id: string; title: { en: string; tw: string | null }; body: { en: string; tw: string | null }; publishedAt: string };

export type NotificationsState = { loaded: boolean; items: Notice[]; unread: number; error: string | null; service?: ServiceNotice[] };

export interface NotificationsBackend {
  readonly mode: "local" | "api";
  getState: () => NotificationsState;
  subscribe: (listener: () => void) => () => void;
  load(): Promise<void>;
  markRead(id: string): Promise<void>;
  markAllRead(): Promise<void>;
}

abstract class Store {
  protected state: NotificationsState;
  private readonly listeners = new Set<() => void>();
  constructor(initial: NotificationsState) {
    this.state = initial;
  }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  getState = () => this.state;
  protected set(change: Partial<NotificationsState>) {
    this.state = { ...this.state, ...change };
    for (const l of this.listeners) l();
  }
}

const countUnread = (items: readonly Notice[]) => items.filter((n) => !n.read).length;

/** Labelled demo notices, so the in-browser demo has something to show. */
export function demoNotices(now: Date): Notice[] {
  const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();
  return [
    { id: "demo-2", kind: "payment_delayed", data: { amount_minor: 15_000, counterparty: "Kofi Owusu", account_name: "MTN MoMo", reference: "MTN-DEMO-77421" }, createdAt: ago(25), read: false, demo: true },
    { id: "demo-1", kind: "money_received", data: { amount_minor: 50_000, account_name: "Telecel Cash" }, createdAt: ago(180), read: false, demo: true },
  ];
}

export class LocalNotifications extends Store implements NotificationsBackend {
  readonly mode = "local" as const;
  private counter = 0;
  constructor(now: () => Date = () => new Date()) {
    const items = demoNotices(now());
    super({ loaded: true, items, unread: countUnread(items), error: null });
    this.now = now;
  }
  private readonly now: () => Date;
  /** Checks run on each load (the demo's bill reminders), as the server does on GET /notifications. */
  private readonly checks: Array<() => void> = [];
  addCheck(check: () => void): void {
    this.checks.push(check);
  }
  async load() {
    for (const check of this.checks) check();
  }
  /** Something happened on this device (demo automation). Newest first. */
  push(kind: NotificationKind, data: NotificationData): void {
    const items = [{ id: `local-${++this.counter}`, kind, data, createdAt: this.now().toISOString(), read: false }, ...this.state.items];
    this.set({ items, unread: countUnread(items) });
  }
  async markRead(id: string) {
    const items = this.state.items.map((n) => (n.id === id ? { ...n, read: true } : n));
    this.set({ items, unread: countUnread(items) });
  }
  async markAllRead() {
    const items = this.state.items.map((n) => ({ ...n, read: true }));
    this.set({ items, unread: 0 });
  }
}

type View = { id: string; kind: NotificationKind; data: NotificationData; created_at: string; read: boolean };
type ServiceView = { id: string; title: { en: string; tw: string | null }; body: { en: string; tw: string | null }; published_at: string };

export class ApiNotifications extends Store implements NotificationsBackend {
  readonly mode = "api" as const;
  constructor(private readonly client = new ApiClient()) {
    super({ loaded: false, items: [], unread: 0, error: null });
  }
  async load() {
    let r;
    try {
      r = await this.client.call<{ items: View[]; unread: number; notices?: ServiceView[] }>("GET", "/notifications");
    } catch {
      // No connection: say so rather than leave an uncaught error behind.
      return this.set({ loaded: true, error: "Couldn't reach the server. Check your connection and try again." });
    }
    if (!r.ok) return this.set({ loaded: true, error: r.message });
    this.set({
      loaded: true,
      error: null,
      unread: r.body.unread,
      items: r.body.items.map((v) => ({ id: v.id, kind: v.kind, data: v.data, createdAt: v.created_at, read: v.read })),
      service: (r.body.notices ?? []).map((v) => ({ id: v.id, title: v.title, body: v.body, publishedAt: v.published_at })),
    });
  }
  async markRead(id: string) {
    // Shown as read at once; the server agrees or the next load corrects it.
    const items = this.state.items.map((n) => (n.id === id ? { ...n, read: true } : n));
    this.set({ items, unread: countUnread(items) });
    await this.client.call("POST", `/notifications/${id}/read`);
  }
  async markAllRead() {
    this.set({ items: this.state.items.map((n) => ({ ...n, read: true })), unread: 0 });
    await this.client.call("POST", "/notifications/read-all");
  }
}
