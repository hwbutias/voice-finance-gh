import { ArrowRight, ShieldCheck } from "lucide-react";
import type { DemoRule } from "../demo";
import type { Strings } from "../i18n";
import { ICON } from "./icon";
import { Money } from "./Money";

export function RulesPreview({ rules, hidden, t, onSeeAll }: { rules: readonly DemoRule[]; hidden: boolean; t: Strings; onSeeAll?: (() => void) | undefined }) {
  return (
    <section className="mt-6 px-5" aria-labelledby="rules-heading">
      <div className="flex items-center justify-between">
        <h2 id="rules-heading" className="text-lg font-semibold">
          {t.smartRules}
        </h2>
        <button type="button" onClick={onSeeAll} className="min-h-9 px-1 text-sm font-medium text-muted hover:text-ink">
          {t.seeAll}
        </button>
      </div>
      {rules.length === 0 && <p className="mt-3 rounded-2xl border border-line bg-surface p-4 text-sm text-muted">{t.automation.empty}</p>}
      <ul className="mt-3 space-y-3">
        {rules.map((rule) => (
          <li key={rule.id} className="rounded-2xl border border-line bg-surface p-4">
            <div className="flex items-center gap-3">
              <span className="grid size-10 place-items-center rounded-full bg-accent text-[#171C46]">
                <ShieldCheck {...ICON} size={20} />
              </span>
              <p className="flex-1 font-medium">{rule.name}</p>
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                  rule.active ? "bg-success/10 text-success" : rule.status === "suspended" ? "bg-error/10 text-error" : "bg-line text-muted"
                }`}
              >
                {rule.status ? t.automation.status[rule.status] : rule.active ? t.active : t.paused}
              </span>
            </div>
            <p className="mt-3 flex flex-wrap items-center gap-1.5 text-sm text-muted">
              <span>
                {rule.source} &gt; <Money amount={rule.threshold} hidden={hidden} />
              </span>
              <ArrowRight {...ICON} size={14} />
              <span>{rule.destination}</span>
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
