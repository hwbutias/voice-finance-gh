import { useState } from "react";
import { ChevronDown, TriangleAlert } from "lucide-react";
import type { BalanceSummary } from "../../../src/balances.js";
import { balanceNotShared, type DemoAccount } from "../demo";
import { formatTime, type Strings } from "../i18n";
import { ICON } from "./icon";
import { LIVE } from "../live";
import { Money } from "./Money";

type Props = { summary: BalanceSummary; accounts: DemoAccount[]; hidden: boolean; t: Strings };

export function BalanceCard({ summary, accounts, hidden, t }: Props) {
  const [open, setOpen] = useState(false);
  // Left out of the total: accounts we couldn't reach, and those whose provider doesn't share a balance.
  const notShared = accounts.filter(balanceNotShared).map((a) => a.displayName);
  const unreachable = summary.unavailable.filter((name) => !notShared.includes(name));

  return (
    <section aria-label={t.totalBalance} className="@container mx-5 rounded-3xl border border-[rgba(127,216,255,0.28)] bg-[linear-gradient(135deg,#1a3a9e_0%,#171c46_55%,#2a1660_100%)] p-5 text-hero-text shadow-[0_0_34px_-8px_rgba(23,107,255,0.55)]">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-hero-muted">{t.totalBalance}</p>
        {LIVE ? (
          // Real mode: mint on Indigo (well above 4.5:1).
          <span className="flex items-center gap-1.5 rounded-full border border-accent/50 px-2 py-0.5 text-[0.6875rem] font-semibold tracking-wide text-accent uppercase" data-testid="live-badge">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-accent" />
            {t.liveMode}
          </span>
        ) : (
          // Amber on Indigo: uses the bright amber (#FBBF24, 9.74:1), not #B45309 (3.24:1).
          <span className="rounded-full border border-hero-warning/50 px-2 py-0.5 text-[0.6875rem] font-semibold tracking-wide text-hero-warning uppercase">
            {t.demoMode}
          </span>
        )}
      </div>

      {/* Never wider than the card: with large text the amount is capped by the card's width. */}
      <p className="mt-2 text-[min(2.25rem,13cqi)] leading-tight font-bold tracking-[-0.02em] whitespace-nowrap">
        {accounts.length > 0 && notShared.length === accounts.length ? <span className="text-[min(1.5rem,9cqi)]">{t.balanceNotShared}</span> : <Money amount={summary.total} hidden={hidden} />}
      </p>

      {unreachable.length > 0 && (
        <p className="mt-2 flex items-start gap-1.5 text-xs text-hero-warning" role="status">
          <TriangleAlert {...ICON} size={14} className="mt-px shrink-0" />
          <span>
            {t.partialTotal} ({unreachable.join(", ")})
          </span>
        </p>
      )}
      {notShared.length > 0 && (
        <p className="mt-2 text-xs text-hero-muted">
          {t.notSharedTotal} ({notShared.join(", ")})
        </p>
      )}

      <div className="mt-4 flex items-center justify-between">
        <p className="text-xs text-hero-muted">
          {summary.asOf ? `${t.lastSynced} ${formatTime(summary.asOf)}` : ""}
        </p>
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          className="flex min-h-9 items-center gap-1 rounded-full px-2 text-xs font-medium text-hero-text hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-accent"
        >
          {open ? t.hideBreakdown : t.showBreakdown}
          <ChevronDown {...ICON} size={16} className={`transition-transform ${open ? "rotate-180" : ""}`} />
        </button>
      </div>

      {open && (
        <ul className="mt-3 space-y-2 border-t border-white/15 pt-3 text-sm">
          {accounts.map((account) => (
            <li key={account.accountId} className="flex justify-between">
              <span className="text-hero-muted">{account.displayName}</span>
              {account.status === "available" ? (
                <Money amount={account.balance} hidden={hidden} />
              ) : balanceNotShared(account) ? (
                <span className="text-hero-muted">{t.balanceNotShared}</span>
              ) : (
                <span className="text-hero-warning">{t.unavailable}</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
