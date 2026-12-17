/**
 * Notifications API (§41): the signed-in user's own notifications only.
 *
 *   GET  /notifications             newest first, with the unread count and live service notices
 *   POST /notifications/:id/read    mark one read
 *   POST /notifications/read-all    mark all read
 */

import { NotificationRepository, ServiceNotices, type Database } from "../db/index.js";
import type { StoredNotification } from "../notifications.js";
import { json, problem, Router, signedIn, type Authenticate, type Handler } from "./http.js";

export type NotificationsDeps = { db: Database; authenticate: Authenticate; now?: () => Date };

export const notificationView = (n: StoredNotification) => ({ id: n.id, kind: n.kind, data: n.data, created_at: n.createdAt, read: n.readAt !== null });

export function createNotificationsApi(deps: NotificationsDeps): Handler {
  const now = deps.now ?? (() => new Date());
  const repo = new NotificationRepository(deps.db);
  const notices = new ServiceNotices(deps.db);
  const signed = signedIn(deps.authenticate);
  const router = new Router();

  router.add(
    "GET",
    "/notifications",
    signed(async (_r, _p, userId) => {
      repo.remindBills(userId, now()); // bill reminders due today appear now
      // Live service notices from the team (ADMIN-001), in both languages when written.
      return json(200, { items: repo.list(userId).map(notificationView), unread: repo.unread(userId), notices: notices.activeFor(userId, now()) });
    }),
  );
  router.add(
    "POST",
    "/notifications/read-all",
    signed(async (_r, _p, userId) => json(200, { marked: repo.markAllRead(userId, now()), unread: 0 })),
  );
  router.add(
    "POST",
    "/notifications/:id/read",
    signed(async (_r, { id }, userId) =>
      repo.markRead(userId, id!, now()) ? json(200, { unread: repo.unread(userId) }) : problem(404, "not_found", "No such notification."),
    ),
  );
  return router.handler();
}
