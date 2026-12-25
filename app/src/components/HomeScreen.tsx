import { useEffect, useMemo, useState } from "react";
import { LIVE } from "../live";
import { Banknote, ChartBar, ChevronRight, Clock, Keyboard, Mic, QrCode, ReceiptText } from "lucide-react";
import { summarizeBalances } from "../../../src/balances.js";
import { DEMO_ACTIVITY, DEMO_DELAYED_ACTIVITY_ID, DEMO_RULES, loadDemoAccounts, type ActivityItem, type DemoAccount, type DemoRule } from "../demo";
import type { Language, Strings } from "../i18n";
import { AccountsStrip } from "./AccountsStrip";
import { BalanceCard } from "./BalanceCard";
import { Header } from "./Header";
import { ICON } from "./icon";
import { QuickActions } from "./QuickActions";
import { RecentActivity } from "./RecentActivity";
import { RulesPreview } from "./RulesPreview";

type Props = {
  /** Real mode: the MoMo wallet is linked from the network's messages (its card shows the balance). */
  walletLinked?: boolean;
  /** Savings goals card (real mode), shown under the assistant. */
  goals?: React.ReactNode;
  t: Strings;
  language: Language;
  onLanguageChange: (language: Language) => void;
  now: Date;
  onOpenActivity: (id: string) => void;
  /** Live rules from the automation store; falls back to the static demo rule. */
  rules?: readonly DemoRule[];
  /** False in real mode: smart rules aren't available there yet. */
  showRules?: boolean;
  onOpenRules?: () => void;
  /** Open the assistant ready for typing. */
  onType?: () => void;
  /** "Hide balances", kept by the app so the assistant respects it too. */
  hidden?: boolean;
  onToggleHidden?: () => void;
  /** Where balances come from (the accounts store); defaults to every demo account. */
  loadAccounts?: () => Promise<DemoAccount[]>;
  /** Changes when accounts change (added, renamed, disconnected), so Home reloads. */
  accountsVersion?: unknown;
  onManageAccounts?: () => void;
  /** Opens Bills, airtime and data (BILL-001). */
  onPayBills?: () => void;
  /** Cash with an agent (CASH-001). */
  onWithdraw?: () => void;
  /** IMG-001: scan a merchant's QR code to pay. */
  onScan?: () => void;
  /** Unread notifications (the bell's badge). */
  unread?: number;
  onOpenNotifications?: () => void;
  /** INS-001: opens Insights. */
  onOpenInsights?: () => void;
  /** Recent payments (from the activity store); defaults to the demo list. */
  activity?: readonly ActivityItem[];
  openableActivity?: readonly string[];
  onSeeAllActivity?: () => void;
  /** Who to greet: the demo user's name, or "" for someone new (we don't ask for a name yet). */
  name?: string;
  /** Phase 5: simplified mode, with fewer things and bigger buttons. */
  simple?: boolean;
  /** Open the assistant (simplified mode's first button). */
  onSpeak?: () => void;
  /** Phase 5: online or not (balances are fetched again when the connection returns). */
  online?: boolean;
  /** Phase 5 low-data mode: balances are reused for a few minutes, with a button to fetch them now. */
  lowData?: boolean;
  onRefreshBalances?: () => void;
  /** Changes when balances should be fetched again. */
  balancesKey?: number;
  /** Phase 5: payments prepared to send later. */
  waitingDrafts?: number;
  onOpenDrafts?: () => void;
};

/** A large, full-width action with a one-line hint (simplified mode). */
function BigAction({ Icon, label, hint, onClick }: { Icon: typeof Mic; label: string; hint: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-20 w-full items-center gap-4 rounded-2xl glass p-4 text-left hover:border-accent focus-visible:outline-2 focus-visible:outline-accent"
    >
      <span className="grid size-12 shrink-0 place-items-center rounded-full bg-accent text-[#171C46]">
        <Icon {...ICON} size={24} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-lg font-semibold">{label}</span>
        <span className="block text-sm text-muted">{hint}</span>
      </span>
      <ChevronRight {...ICON} size={20} className="shrink-0 text-muted" />
    </button>
  );
}

export function HomeScreen({ goals, walletLinked = false, t, language, onLanguageChange, now, onOpenActivity, rules = DEMO_RULES, onOpenRules, onType, hidden: hiddenProp, onToggleHidden, loadAccounts = loadDemoAccounts, accountsVersion, onManageAccounts, activity = DEMO_ACTIVITY, openableActivity = [DEMO_DELAYED_ACTIVITY_ID], onSeeAllActivity, onPayBills, onWithdraw, onScan, unread = 0, onOpenNotifications, onOpenInsights, name = "Akua", simple = false, onSpeak, waitingDrafts = 0, onOpenDrafts, online = true, lowData = false, onRefreshBalances, balancesKey = 0, showRules = true }: Props) {
  const [accounts, setAccounts] = useState<DemoAccount[] | null>(null);
  const [hiddenLocal, setHiddenLocal] = useState(false);
  const hidden = hiddenProp ?? hiddenLocal;

  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    loadAccounts().then(
      (loaded) => {
        if (cancelled) return;
        setAccounts(loaded);
        setFailed(false);
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [loadAccounts, accountsVersion, online, balancesKey]);

  const summary = useMemo(() => (accounts ? summarizeBalances(accounts) : null), [accounts]);
  // The wallet is linked from MoMo messages and no partner account exists: its card above shows the
  // real balance, so the empty partner balance (GH₵0.00), "no wallet linked yet" and an empty
  // recent list would only contradict it.
  const viaMessages = LIVE && walletLinked && (accounts?.length ?? 0) === 0;

  return (
    <>
      <Header
        name={name}
        t={t}
        language={language}
        onLanguageChange={onLanguageChange}
        hidden={hidden}
        onToggleHidden={onToggleHidden ?? (() => setHiddenLocal(!hiddenLocal))}
        unread={unread}
        {...(onOpenNotifications ? { onOpenNotifications } : {})}
        now={now}
      />
      {waitingDrafts > 0 && onOpenDrafts && (
        <button
          type="button"
          onClick={onOpenDrafts}
          className="mx-5 mt-4 flex min-h-12 w-[calc(100%-2.5rem)] items-center gap-3 rounded-2xl border border-brand/30 bg-surface px-4 text-left font-medium hover:border-accent focus-visible:outline-2 focus-visible:outline-accent dark:border-accent/40"
        >
          <Clock {...ICON} size={20} className="shrink-0 text-brand dark:text-accent" />
          <span className="flex-1">{t.offline.homeRow(waitingDrafts)}</span>
          <ChevronRight {...ICON} size={18} className="text-muted" />
        </button>
      )}
      {onSpeak && !simple && (
        // The AI companion: the heart of the app. Tapping it opens the assistant, listening.
        <div className="relative flex flex-col items-center px-5 pt-4 pb-5 text-center">
          <span aria-hidden="true" className="breathe pointer-events-none absolute top-2 size-36 rounded-full bg-accent/10" />
          <button type="button" onClick={onSpeak} aria-label={t.voice.tapToSpeak} className="companion relative grid size-24 place-items-center rounded-full text-accent focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent">
            <Mic {...ICON} size={30} strokeWidth={2} />
          </button>
          <h2 className="mt-5 text-[1.625rem] leading-tight font-semibold">{t.voice.homeAsk}</h2>
          <p className="mt-1 text-sm text-muted">{t.voice.homeAskHint}</p>
        </div>
      )}
      {goals}
      {accounts && summary ? (
        <>
          {!viaMessages && (
          <div className="mt-2">
            <BalanceCard summary={summary} accounts={accounts} hidden={hidden} t={t} />
            {lowData && onRefreshBalances && (
              <p className="mx-5 mt-1 flex flex-wrap items-center justify-end gap-x-2 text-right text-xs text-muted">
                {t.lowData.reused}
                <button type="button" onClick={onRefreshBalances} className="min-h-11 font-medium text-brand underline underline-offset-2 dark:text-accent">
                  {t.lowData.refreshBalances}
                </button>
              </p>
            )}
          </div>
          )}
          {simple ? (
            <>
              <section className="mt-5 space-y-3 px-5" aria-label={t.quickActions}>
                {onSpeak && <BigAction Icon={Mic} label={t.simple.speak} hint={t.simple.speakHint} onClick={onSpeak} />}
                {onPayBills && <BigAction Icon={ReceiptText} label={t.simple.bills} hint={t.simple.billsHint} onClick={onPayBills} />}
                {onWithdraw && <BigAction Icon={Banknote} label={t.simple.cash} hint={t.simple.cashHint} onClick={onWithdraw} />}
              </section>
              <RecentActivity
                items={activity.slice(0, 3)}
                hidden={hidden}
                t={t}
                openable={openableActivity}
                onOpen={onOpenActivity}
                {...(onSeeAllActivity ? { onSeeAll: onSeeAllActivity } : {})}
              />
              <p className="px-5 pt-2 pb-6 text-center text-xs text-muted">{t.simple.switchBack}</p>
            </>
          ) : (
            <>
              {onType && (
                <div className="px-5 pt-4">
                  <button
                    type="button"
                    onClick={onType}
                    className="flex min-h-12 w-full items-center gap-3 rounded-2xl glass px-4 text-left text-muted hover:border-accent focus-visible:outline-2 focus-visible:outline-accent"
                  >
                    <Keyboard {...ICON} size={20} />
                    <span>{t.typeEntry}</span>
                  </button>
                </div>
              )}
              <QuickActions t={t} {...(onSpeak ? { onSend: onSpeak } : {})} {...(onPayBills ? { onPayBills } : {})} {...(onWithdraw ? { onWithdraw } : {})} />
              {onScan && (
                <button
                  type="button"
                  onClick={onScan}
                  className="mx-5 mt-3 flex min-h-12 w-[calc(100%-2.5rem)] items-center gap-3 rounded-2xl glass px-4 text-left text-sm font-medium hover:border-accent focus-visible:outline-2 focus-visible:outline-accent"
                >
                  <QrCode {...ICON} size={20} /> {t.scan.open}
                </button>
              )}
              {!viaMessages && <AccountsStrip accounts={accounts} hidden={hidden} t={t} {...(onManageAccounts ? { onManage: onManageAccounts } : {})} />}
              {accounts.length === 0 && onManageAccounts && !viaMessages && (
                <button type="button" onClick={onManageAccounts} className="mx-5 mt-1 min-h-12 w-[calc(100%-2.5rem)] rounded-2xl border border-dashed border-line px-4 text-left text-sm text-muted hover:border-accent">
                  {LIVE ? t.accounts.noneYetLive : t.accounts.noneYet}
                </button>
              )}
              {showRules && <RulesPreview rules={rules} hidden={hidden} t={t} onSeeAll={onOpenRules} />}
              {onOpenInsights && (
                <button
                  type="button"
                  onClick={onOpenInsights}
                  className="mx-5 mt-4 flex w-[calc(100%-2.5rem)] items-center gap-3 rounded-2xl glass p-4 text-left hover:border-accent focus-visible:outline-2 focus-visible:outline-accent"
                >
                  <span className="grid size-10 shrink-0 place-items-center rounded-full bg-accent text-[#171C46]">
                    <ChartBar {...ICON} size={20} />
                  </span>
                  <span className="min-w-0">
                    <span className="block font-semibold">{t.insights.homeTitle}</span>
                    <span className="block text-sm text-muted">{t.insights.homeBody}</span>
                  </span>
                </button>
              )}
              {!(viaMessages && activity.length === 0) && <RecentActivity
                items={activity}
                hidden={hidden}
                t={t}
                openable={openableActivity}
                onOpen={onOpenActivity}
                {...(onSeeAllActivity ? { onSeeAll: onSeeAllActivity } : {})}
              />}
            </>
          )}
        </>
      ) : (
        <p className="px-5 py-10 text-center text-muted" role="status">
          {failed ? (online ? t.balancesFailed : t.balancesOffline) : t.loading}
        </p>
      )}
    </>
  );
}
