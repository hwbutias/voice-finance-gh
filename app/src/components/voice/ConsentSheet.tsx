import { Mic } from "lucide-react";
import type { Strings } from "../../i18n";
import { ICON } from "../icon";

/** Asked once before the real microphone is used (PRD §32.2: informed, revocable consent). */
export function ConsentSheet({ t, onAllow, onLater }: { t: Strings; onAllow: () => void; onLater: () => void }) {
  return (
    <div className="absolute inset-0 z-20 flex items-end bg-black/40" role="dialog" aria-modal="true" aria-labelledby="consent-title">
      <div className="w-full rounded-t-[24px] bg-surface p-5 pb-[max(env(safe-area-inset-bottom),20px)]">
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-line" aria-hidden="true" />
        <h2 id="consent-title" className="flex items-center gap-2 text-lg font-semibold">
          <Mic {...ICON} size={20} />
          {t.voice.consentTitle}
        </h2>
        <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-[1.45]">
          {t.voice.consentBody.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <div className="mt-5 grid grid-cols-2 gap-2">
          <button type="button" onClick={onLater} className="min-h-12 rounded-2xl border border-line text-base font-medium hover:border-accent">
            {t.voice.consentLater}
          </button>
          <button type="button" onClick={onAllow} className="min-h-12 rounded-2xl bg-brand text-base font-medium text-hero-text hover:opacity-90 dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]">
            {t.voice.consentAllow}
          </button>
        </div>
      </div>
    </div>
  );
}
