import { useEffect, useState, useSyncExternalStore } from "react";
import { ArrowDownLeft, ArrowLeft, BellRing, Volume2, CalendarClock, CircleCheck, CircleX, Clock, Megaphone, Repeat, ShieldAlert, Smartphone, TriangleAlert, Undo2 } from "lucide-react";
import type { NotificationKind } from "../../../src/notifications.js";
import type { Strings } from "../i18n";
import { deviceAlertsOn, deviceAlertsSupported, turnOffDeviceAlerts, turnOnDeviceAlerts } from "../notifications/device";
import { pushSupported, turnOffPush, turnOnPush } from "../notifications/push";
import { ApiClient } from "../api/client";
import type { Notice, NotificationsBackend } from "../notifications/store";
import { noticeText } from "../notifications/text";
import { setSpokenAlerts, spokenAlertsOn } from "../notifications/spoken";
import { onVoicesChanged, type BrowserVoice } from "../voice/voice-out";
import { ICON } from "./icon";

type Props = {
  store: NotificationsBackend;
  t: Strings;
  en: boolean;
  hidden: boolean;
  onBack: () => void;
  /** A payment's details, when there is one to open. */
  onOpenPayment?: ((id: string) => void) | undefined;
  onOpenRules: () => void;
  /** A bill reminder opens that saved biller on the Bills screen. */
  onOpenBill: (savedId: string) => void;
  /** Security notices open the Safety screen (FRAUD-001). */
  onOpenSafety: () => void;
  /** Spoken alerts: this phone's voices (absent: the switch isn't shown). */
  voice?: Pick<BrowserVoice, "available" | "canSpeak" | "speakIn"> | undefined;
};

const ICONS: Record<NotificationKind, { icon: typeof CircleCheck; tone: string }> = {
  payment_succeeded: { icon: CircleCheck, tone: "text-success" },
  payment_failed: { icon: CircleX, tone: "text-error" },
  payment_delayed: { icon: Clock, tone: "text-warning" },
  payment_reversed: { icon: Undo2, tone: "text-muted" },
  money_received: { icon: ArrowDownLeft, tone: "text-success" },
  rule_moved: { icon: Repeat, tone: "text-brand dark:text-accent" },
  rule_failed: { icon: CircleX, tone: "text-error" },
  rule_ready: { icon: BellRing, tone: "text-warning" },
  rule_skipped: { icon: Repeat, tone: "text-muted" },
  rule_suspended: { icon: Clock, tone: "text-error" },
  bill_due: { icon: CalendarClock, tone: "text-warning" },
  security_sign_in: { icon: Smartphone, tone: "text-warning" },
  security_paused: { icon: ShieldAlert, tone: "text-error" },
  money_reminder: { icon: BellRing, tone: "text-brand" },
  low_balance: { icon: TriangleAlert, tone: "text-warning" },
};

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** Everything the app told the user about, newest first. Opening one marks it read. */
export function NotificationsScreen({ store, t, en, hidden, onBack, onOpenPayment, onOpenRules, onOpenBill, onOpenSafety, voice }: Props) {
  const state = useSyncExternalStore(store.subscribe, store.getState);
  const n = t.notices;
  const [alerts, setAlerts] = useState(deviceAlertsOn());
  const [denied, setDenied] = useState(false);
  const [spoken, setSpoken] = useState(spokenAlertsOn());
  const language = en ? "en" : "tw";
  const [, voicesLoaded] = useState(0);
  useEffect(() => onVoicesChanged(() => voicesLoaded((v) => v + 1)), []);
  const canSpeak = voice?.canSpeak(language) ?? false;
  const toggleSpoken = () => {
    setSpokenAlerts(!spoken);
    // Turning on says so out loud: the user hears what it will sound like.
    if (!spoken) voice?.speakIn(n.spokenOn, language);
    setSpoken(!spoken);
  };
  useEffect(() => void store.load(), [store]);

  const open = (notice: Notice) => {
    void store.markRead(notice.id);
    // A transfer waiting for approval opens that payment, where the user confirms or cancels it.
    if (notice.kind === "rule_ready" && notice.data.transaction_id && onOpenPayment) return onOpenPayment(notice.data.transaction_id);
    if (notice.kind.startsWith("rule_")) return onOpenRules();
    if (notice.kind.startsWith("security_")) return onOpenSafety();
    if (notice.kind === "bill_due" && notice.data.saved_biller_id) return onOpenBill(notice.data.saved_biller_id);
    if (notice.data.transaction_id && onOpenPayment) onOpenPayment(notice.data.transaction_id);
  };
  // With the server, alerts also come while the app is closed (web push, decision 7).
  const push = store.mode === "api" && pushSupported();
  const [pushFailed, setPushFailed] = useState(false);
  const toggleAlerts = async () => {
    setPushFailed(false);
    if (alerts) {
      turnOffDeviceAlerts();
      if (push) await turnOffPush(new ApiClient());
      return setAlerts(false);
    }
    const on = await turnOnDeviceAlerts();
    setAlerts(on);
    setDenied(!on);
    if (on && push) setPushFailed(!(await turnOnPush(new ApiClient(), en ? "en" : "tw", hidden)).ok);
  };

  return (
    <div className="flex h-full flex-col bg-canvas">
      <header className="flex items-center gap-2 px-3 pt-3 pb-2">
        <button type="button" onClick={onBack} aria-label={t.accounts.back} className="grid size-12 place-items-center rounded-full hover:bg-line/60 focus-visible:outline-2 focus-visible:outline-accent">
          <ArrowLeft {...ICON} size={22} />
        </button>
        <h1 className="flex-1 text-[1.375rem] font-semibold">{t.notifications}</h1>
        <button type="button" onClick={() => void store.markAllRead()} disabled={state.unread === 0} className="min-h-11 rounded-xl px-3 text-sm font-medium text-brand disabled:opacity-40 dark:text-accent">
          {n.markAll}
        </button>
      </header>
      <main className="flex-1 overflow-y-auto px-5 pb-8">
        {store.mode === "local" && <p className="rounded-xl border border-dashed border-line p-3 text-xs text-muted">{n.demo}</p>}
        {state.error && <p role="alert" className="mt-3 rounded-xl border border-error/30 bg-error/5 p-3 text-sm text-error">{state.error}</p>}

        {deviceAlertsSupported() && (
          <section className="mt-3 flex items-start gap-3 rounded-2xl bg-surface p-4">
            <BellRing {...ICON} size={20} className="mt-0.5 shrink-0 text-muted" />
            <div className="flex-1">
              <p className="text-sm font-medium">{n.deviceTitle}</p>
              <p className="mt-0.5 text-xs text-muted">{denied ? n.deviceDenied : pushFailed ? n.pushFailed : hidden ? n.deviceHidden : push ? n.pushBody : n.deviceBody}</p>
            </div>
            <button type="button" role="switch" aria-checked={alerts} aria-label={n.deviceTitle} onClick={() => void toggleAlerts()} className={`relative mt-0.5 h-7 w-12 shrink-0 rounded-full transition ${alerts ? "bg-brand dark:bg-accent dark:text-brand" : "bg-line"}`}>
              <span className={`absolute top-0.5 size-6 rounded-full bg-white shadow transition-all ${alerts ? "left-[22px]" : "left-0.5"}`} />
            </button>
          </section>
        )}

        {voice?.available && (
          <section className="mt-3 flex items-start gap-3 rounded-2xl bg-surface p-4">
            <Volume2 {...ICON} size={20} className="mt-0.5 shrink-0 text-muted" />
            <div className="flex-1">
              <p className="text-sm font-medium">{n.spokenTitle}</p>
              <p className="mt-0.5 text-xs text-muted">{!canSpeak ? n.spokenNoVoice : hidden ? n.spokenHidden : n.spokenBody}</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={spoken && canSpeak}
              aria-label={n.spokenTitle}
              disabled={!canSpeak}
              onClick={toggleSpoken}
              className={`relative mt-0.5 h-7 w-12 shrink-0 rounded-full transition disabled:opacity-40 ${spoken && canSpeak ? "bg-brand dark:bg-accent dark:text-brand" : "bg-line"}`}
            >
              <span className={`absolute top-0.5 size-6 rounded-full bg-white shadow transition-all ${spoken && canSpeak ? "left-[22px]" : "left-0.5"}`} />
            </button>
          </section>
        )}

        {(state.service ?? []).length > 0 && (
          <section className="mt-3 space-y-2" aria-label={n.serviceTitle}>
            {(state.service ?? []).map((s) => (
              <article key={s.id} className="flex items-start gap-3 rounded-2xl border border-brand/20 bg-surface p-4 dark:border-accent/30">
                <Megaphone {...ICON} size={20} className="mt-0.5 shrink-0 text-brand dark:text-accent" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold tracking-wide text-muted uppercase">{n.serviceTitle}</p>
                  <h2 className="mt-0.5 text-sm font-semibold">{!en && s.title.tw ? s.title.tw : s.title.en}</h2>
                  <p className="mt-0.5 text-sm text-muted">{!en && s.body.tw ? s.body.tw : s.body.en}</p>
                  <p className="mt-1 text-xs text-muted">
                    {when(s.publishedAt)} · {n.serviceSafe}
                  </p>
                </div>
              </article>
            ))}
          </section>
        )}

        {state.loaded && state.items.length === 0 && <p className="mt-8 text-center text-sm text-muted">{n.empty}</p>}
        <ul className="mt-3 space-y-2" aria-label={t.notifications}>
          {state.items.map((notice) => {
            const text = noticeText(notice, en, hidden);
            const { icon: Icon, tone } = ICONS[notice.kind];
            return (
              <li key={notice.id}>
                <button type="button" onClick={() => open(notice)} className={`flex w-full items-start gap-3 rounded-2xl p-4 text-left ${notice.read ? "bg-surface" : "bg-surface ring-2 ring-accent/50"}`}>
                  <Icon {...ICON} size={20} className={`mt-0.5 shrink-0 ${tone}`} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="flex-1 text-sm font-semibold">{text.title}</span>
                      {!notice.read && <span className="size-2 shrink-0 rounded-full bg-error" aria-label={t.unread} />}
                    </span>
                    <span className="mt-0.5 block text-sm text-muted">{text.body}</span>
                    <span className="mt-1 block text-xs text-muted">
                      {when(notice.createdAt)}
                      {notice.demo ? ` · ${t.demoMode}` : ""}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </main>
    </div>
  );
}
