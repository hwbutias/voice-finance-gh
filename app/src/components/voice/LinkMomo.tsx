/**
 * "Link your MoMo number": the sign-in number, the network it most likely is, one tap to confirm
 * (or pick another). After that the app shows that network's services and uses its menus. Nothing
 * is dialled and no PIN is ever asked for: every payment still stops at the network's PIN screen.
 */
import { useState } from "react";
import { Smartphone } from "lucide-react";
import type { Strings } from "../../i18n";
import { ICON } from "../icon";
import { MOMO_NETWORKS, networkName, savedNetwork, type MomoNetwork } from "../../voice/ussd";
import { suggestOwnNetwork } from "../../voice/own-network";

const masked = (national: string) => `${national.slice(0, 3)} ••• ${national.slice(-4)}`;

export function LinkMomo({ t, phone, onLinked }: { t: Strings; phone: string; onLinked: (network: MomoNetwork) => void }) {
  const l = t.networks.link;
  const guess = suggestOwnNetwork(phone);
  const [choosing, setChoosing] = useState(guess === null);
  const link = (n: MomoNetwork) => {
    savedNetwork.set(n);
    onLinked(n);
  };
  return (
    <section aria-labelledby="link-momo-title" data-testid="link-momo" className="glass rounded-2xl p-4">
      <p className="eyebrow flex items-center gap-1.5">
        <Smartphone {...ICON} size={14} />
        {l.eyebrow}
      </p>
      <h2 id="link-momo-title" className="mt-1.5 text-[1.5rem] leading-tight">{l.title}</h2>
      <p className="mt-1 text-sm text-muted">{guess && !choosing ? l.looksLike(masked(phone), networkName(guess, true)) : l.pick(masked(phone))}</p>
      {guess && !choosing ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" data-testid="link-momo-yes" onClick={() => link(guess)} className="glow-button min-h-11 rounded-full px-5 text-sm">
            {l.yes(networkName(guess, true))}
          </button>
          <button type="button" onClick={() => setChoosing(true)} className="min-h-11 rounded-full border border-line px-4 text-sm font-medium hover:border-accent">
            {l.other}
          </button>
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label={l.title}>
          {MOMO_NETWORKS.map((n) => (
            <button key={n} type="button" data-testid={`link-momo-${n}`} onClick={() => link(n)} className="min-h-11 rounded-full border border-line px-4 text-sm font-medium hover:border-accent">
              {networkName(n, true)}
            </button>
          ))}
        </div>
      )}
      <p className="mt-3 text-xs text-muted">{l.safe}</p>
    </section>
  );
}
