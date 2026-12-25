/**
 * Your MoMo line, in Profile: the network the assistant uses (MTN, Telecel or AT) and, on a two-SIM
 * phone, which SIM dials the MoMo menu. The SIM with the signed-in number is chosen by itself when
 * the phone knows the SIMs' numbers; otherwise the phone asks once, and it can be changed here.
 */
import { useEffect, useState } from "react";
import { chooseSim, simInfo } from "../../native/bridge";
import type { Strings } from "../../i18n";
import { savedNetwork } from "../../voice/ussd";

type Network = "mtn" | "telecel" | "at";
const NAMES: Record<Network, string> = { mtn: "MTN", telecel: "Telecel", at: "AT" };

export function MomoLine({ t }: { t: Strings }) {
  const m = t.momoLine;
  const [network, setNetwork] = useState<Network | null>(() => savedNetwork.get());
  const [sim, setSim] = useState(() => simInfo());
  const [busy, setBusy] = useState(false);
  useEffect(() => setSim(simInfo()), []);
  return (
    <section aria-label={m.title} data-testid="momo-line" className="mt-3 rounded-2xl glass px-4 py-3">
      <p className="font-medium">{m.title}</p>
      <p className="mt-0.5 text-xs text-muted">{m.network}</p>
      <div role="group" aria-label={m.network} className="mt-2 flex gap-2">
        {(Object.keys(NAMES) as Network[]).map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={network === n}
            data-testid={`momo-network-${n}`}
            onClick={() => (savedNetwork.set(n), setNetwork(n))}
            className={`min-h-11 flex-1 rounded-full border px-3 text-sm font-medium ${network === n ? "border-accent bg-accent/15" : "border-line"}`}
          >
            {NAMES[n]}
          </button>
        ))}
      </div>
      {sim && sim.sims >= 2 && (
        <div className="mt-3 flex items-center justify-between gap-3 border-t border-line pt-3" data-testid="momo-sim">
          <span className="min-w-0">
            <span className="block text-sm">{m.sim}</span>
            <span className="block truncate text-xs text-muted">{sim.saved ?? m.simAsk}</span>
          </span>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              await chooseSim();
              setBusy(false);
              setSim(simInfo());
            }}
            className="min-h-11 shrink-0 rounded-full border border-line px-4 text-sm font-medium hover:border-accent disabled:opacity-60"
          >
            {m.change}
          </button>
        </div>
      )}
    </section>
  );
}
