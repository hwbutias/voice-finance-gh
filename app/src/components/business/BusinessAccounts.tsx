import { useEffect, useState, useSyncExternalStore } from "react";
import { ArrowRightLeft, Landmark, Wallet } from "lucide-react";
import { add, ZERO } from "../../../../src/money.js";
import type { AccountsBackend } from "../../accounts/store";
import type { DemoAccount } from "../../demo";
import type { Strings } from "../../i18n";
import type { RuleHandoff } from "../../voice/session";
import { ICON } from "../icon";
import { Money } from "../Money";

type Props = { accounts: AccountsBackend; t: Strings; /** Absent in real mode (smart rules aren't available there yet). */ onSweep?: (rule: RuleHandoff) => void };

/**
 * ACC-10 / UNI-04: the accounts the owner uses for the business, kept apart
 * from personal ones, and a revenue sweep built on the automation rules.
 */
export function BusinessAccounts({ accounts, t, onSweep }: Props) {
  const g = t.business.accounts;
  const state = useSyncExternalStore(accounts.subscribe, accounts.getState);
  const [choosing, setChoosing] = useState(false);
  const [balances, setBalances] = useState<DemoAccount[]>([]);
  useEffect(() => void accounts.load(), [accounts]);
  useEffect(() => {
    let live = true;
    void accounts.balances().then((b) => live && setBalances(b));
    return () => void (live = false);
  }, [accounts, state.accounts]);

  const connected = state.accounts.filter((a) => a.status === "connected");
  const business = connected.filter((a) => a.purpose === "business");
  const balanceOf = (id: string) => balances.find((b) => b.accountId === id);
  const known = business.map((a) => balanceOf(a.id)).filter((b): b is Extract<DemoAccount, { status: "available" }> => b?.status === "available");
  const total = known.reduce((sum, b) => add(sum, b.balance), ZERO);

  const wallet = business.find((a) => a.kind === "mobile_money");
  const bank = business.find((a) => a.kind === "bank") ?? connected.find((a) => a.kind === "bank");

  return (
    <section aria-label={g.title} className="mx-5 mt-4 rounded-2xl border border-line bg-surface p-4">
      <div className="flex items-start justify-between gap-2">
        <h2 className="font-semibold">{g.title}</h2>
        <button type="button" onClick={() => setChoosing(!choosing)} className="min-h-9 text-sm font-medium underline">
          {choosing ? g.done : g.choose}
        </button>
      </div>

      {choosing ? (
        <ul className="mt-2 divide-y divide-line">
          {connected.map((a) => (
            <li key={a.id}>
              <label className="flex min-h-12 cursor-pointer items-center gap-3 py-2">
                {a.kind === "bank" ? <Landmark {...ICON} size={18} /> : <Wallet {...ICON} size={18} />}
                <span className="min-w-0 flex-1 text-sm">
                  {a.name}
                  <span className="block text-xs text-muted">{a.masked}</span>
                </span>
                <input
                  type="checkbox"
                  role="switch"
                  aria-label={g.useFor(a.name)}
                  checked={a.purpose === "business"}
                  onChange={(e) => void accounts.setPurpose(a.id, e.target.checked ? "business" : "personal")}
                  className="size-5 accent-[var(--color-brand)]"
                />
              </label>
            </li>
          ))}
        </ul>
      ) : business.length === 0 ? (
        <p className="mt-1 text-sm text-muted">{g.none}</p>
      ) : (
        <>
          <ul className="mt-2 space-y-1.5 text-sm">
            {business.map((a) => {
              const b = balanceOf(a.id);
              return (
                <li key={a.id} className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-2">
                    {a.kind === "bank" ? <Landmark {...ICON} size={16} /> : <Wallet {...ICON} size={16} />}
                    <span className="truncate">{a.name}</span>
                  </span>
                  {b?.status === "available" ? <Money amount={b.balance} className="font-medium" /> : <span className="text-xs text-muted">{g.unavailable}</span>}
                </li>
              );
            })}
          </ul>
          <p className="mt-2 flex justify-between border-t border-line pt-2 text-sm font-semibold">
            <span>{g.total}</span>
            <Money amount={total} />
          </p>
          {known.length < business.length && <p className="mt-1 text-xs text-warning">{g.partial}</p>}
        </>
      )}

      {!choosing && onSweep && (
        <div className="mt-3 border-t border-line pt-3">
          <button
            type="button"
            disabled={!wallet || !bank}
            onClick={() => wallet && bank && onSweep({ sourceAccountId: wallet.id, sourceName: wallet.name, destinationAccountId: bank.id, destinationName: bank.name, keep: null, dailyLimit: null })}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-line font-medium disabled:opacity-50"
          >
            <ArrowRightLeft {...ICON} size={18} />
            {g.sweep}
          </button>
          <p className="mt-1 text-xs text-muted">{wallet && bank ? g.sweepHint : g.sweepNeeds}</p>
        </div>
      )}
    </section>
  );
}
