import { Landmark, Smartphone } from "lucide-react";
import { balanceNotShared, type DemoAccount } from "../demo";
import type { Strings } from "../i18n";
import { ICON } from "./icon";
import { Money } from "./Money";

export function AccountsStrip({ accounts, hidden, t, onManage }: { accounts: DemoAccount[]; hidden: boolean; t: Strings; onManage?: () => void }) {
  return (
    <section className="mt-6" aria-labelledby="accounts-heading">
      <div className="flex items-center justify-between px-5">
        <h2 id="accounts-heading" className="text-lg font-semibold">
          {t.connectedAccounts}
        </h2>
        {onManage && (
          <button type="button" onClick={onManage} className="min-h-11 px-2 text-sm font-medium text-ink underline-offset-4 hover:underline">
            {t.accounts.manage}
          </button>
        )}
      </div>
      <ul className="mt-3 flex snap-x gap-3 overflow-x-auto px-5 pb-1 [scrollbar-width:none]">
        {accounts.map((account) => {
          const Icon = account.kind === "bank" ? Landmark : Smartphone;
          const ok = account.status === "available";
          // Connected, but the provider doesn't share balances: not a problem to warn about.
          const fine = ok || balanceNotShared(account);
          return (
            <li
              key={account.accountId}
              className="w-40 shrink-0 snap-start rounded-2xl border border-line bg-surface p-4"
            >
              <div className="flex items-center justify-between">
                <span className="grid size-9 place-items-center rounded-full bg-brand/10 text-ink dark:bg-white/10">
                  <Icon {...ICON} size={18} />
                </span>
                <span className={`flex items-center gap-1 text-[0.6875rem] ${fine ? "text-success" : "text-warning"}`}>
                  <span className={`size-1.5 rounded-full ${fine ? "bg-success" : "bg-warning"}`} aria-hidden="true" />
                  {fine ? t.connected : t.unavailable}
                </span>
              </div>
              <p className="mt-3 truncate text-sm text-muted">{account.displayName}</p>
              {ok ? (
                <p className="mt-0.5 text-base font-semibold">
                  <Money amount={account.balance} hidden={hidden} />
                </p>
              ) : fine ? (
                <p className="mt-1 text-xs text-muted">{t.balanceNotShared}</p>
              ) : (
                <p className="mt-0.5 text-base font-semibold">—</p>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
