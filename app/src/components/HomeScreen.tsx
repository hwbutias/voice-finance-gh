import { useEffect, useMemo, useState } from "react";
import { Keyboard } from "lucide-react";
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
  t: Strings;
  language: Language;
  onLanguageChange: (language: Language) => void;
  now: Date;
  onOpenActivity: (id: string) => void;
  /** Live rules from the automation store; falls back to the static demo rule. */
  rules?: readonly DemoRule[];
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
  /** Recent payments (from the activity store); defaults to the demo list. */
  activity?: readonly ActivityItem[];
  openableActivity?: readonly string[];
  onSeeAllActivity?: () => void;
};

export function HomeScreen({ t, language, onLanguageChange, now, onOpenActivity, rules = DEMO_RULES, onOpenRules, onType, hidden: hiddenProp, onToggleHidden, loadAccounts = loadDemoAccounts, accountsVersion, onManageAccounts, activity = DEMO_ACTIVITY, openableActivity = [DEMO_DELAYED_ACTIVITY_ID], onSeeAllActivity }: Props) {
  const [accounts, setAccounts] = useState<DemoAccount[] | null>(null);
  const [hiddenLocal, setHiddenLocal] = useState(false);
  const hidden = hiddenProp ?? hiddenLocal;

  useEffect(() => {
    let cancelled = false;
    loadAccounts().then((loaded) => {
      if (!cancelled) setAccounts(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [loadAccounts, accountsVersion]);

  const summary = useMemo(() => (accounts ? summarizeBalances(accounts) : null), [accounts]);

  return (
    <>
      <Header
        name="Akua"
        t={t}
        language={language}
        onLanguageChange={onLanguageChange}
        hidden={hidden}
        onToggleHidden={onToggleHidden ?? (() => setHiddenLocal(!hiddenLocal))}
        unread={2}
        now={now}
      />
      {accounts && summary ? (
        <>
          <div className="mt-2">
            <BalanceCard summary={summary} accounts={accounts} hidden={hidden} t={t} />
          </div>
          {onType && (
            <div className="px-5 pt-4">
              <button
                type="button"
                onClick={onType}
                className="flex min-h-12 w-full items-center gap-3 rounded-2xl border border-line bg-surface px-4 text-left text-muted hover:border-accent focus-visible:outline-2 focus-visible:outline-accent"
              >
                <Keyboard {...ICON} size={20} />
                <span>{t.typeEntry}</span>
              </button>
            </div>
          )}
          <QuickActions t={t} />
          <AccountsStrip accounts={accounts} hidden={hidden} t={t} {...(onManageAccounts ? { onManage: onManageAccounts } : {})} />
          <RulesPreview rules={rules} hidden={hidden} t={t} onSeeAll={onOpenRules} />
          <RecentActivity
            items={activity}
            hidden={hidden}
            t={t}
            openable={openableActivity}
            onOpen={onOpenActivity}
            {...(onSeeAllActivity ? { onSeeAll: onSeeAllActivity } : {})}
          />
        </>
      ) : (
        <p className="px-5 py-10 text-center text-muted" role="status">
          {t.loading}
        </p>
      )}
    </>
  );
}
