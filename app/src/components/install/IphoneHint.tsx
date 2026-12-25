/**
 * On an iPhone or iPad in Safari (not yet added to the Home Screen): a one-time tip on adding the
 * website to the Home Screen, where it opens like an app. There is no App Store app.
 */
import { useState } from "react";
import { Share, X } from "lucide-react";
import type { Strings } from "../../i18n";

const KEY = "iphoneHintDone";

export function onIphoneSafari(nav: Navigator = navigator): boolean {
  const ua = nav.userAgent;
  const apple = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && nav.maxTouchPoints > 1);
  const safari = /Safari\//.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA\//.test(ua);
  const installed = (nav as Navigator & { standalone?: boolean }).standalone === true;
  return apple && safari && !installed;
}

export function IphoneHint({ t }: { t: Strings }) {
  const [show, setShow] = useState(() => {
    try {
      return onIphoneSafari() && localStorage.getItem(KEY) !== "1";
    } catch {
      return false;
    }
  });
  if (!show) return null;
  const done = () => {
    try {
      localStorage.setItem(KEY, "1");
    } catch {
      // Private mode: shown again next time.
    }
    setShow(false);
  };
  return (
    <div role="note" data-testid="iphone-hint" className="glass fixed inset-x-3 bottom-[10.5rem] z-40 flex items-start gap-3 rounded-2xl p-3 text-sm shadow-lg">
      <Share size={20} aria-hidden="true" className="mt-0.5 shrink-0 text-accent" />
      <p className="min-w-0 flex-1">
        <span className="block font-medium">{t.iphoneHint.title}</span>
        <span className="block text-muted">{t.iphoneHint.body}</span>
      </p>
      <button type="button" aria-label={t.iphoneHint.close} onClick={done} className="-m-1 flex min-h-11 min-w-11 items-center justify-center rounded-full">
        <X size={18} aria-hidden="true" />
      </button>
    </div>
  );
}
