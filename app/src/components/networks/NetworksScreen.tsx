/**
 * Networks: MTN MoMo, Telecel Cash and AT Money side by side. Pick one to see what its USSD menu
 * does (code, published steps, where the code comes from), make it "your network" (the chat uses
 * the same choice), and start any service in the chat, where the usual checks and confirmation
 * apply. Nothing here sends money or dials by itself.
 */
import { useState } from "react";
import { ArrowLeft, Check, MessageCircle, Phone, ShieldCheck } from "lucide-react";
import type { Language, Strings } from "../../i18n";
import { ICON } from "../icon";
import { MOMO_NETWORKS, networkName, savedNetwork, telLink, type MomoNetwork } from "../../voice/ussd";
import { servicesFor } from "../../voice/network-services";

export function NetworksScreen({ t, language, onBack, onAsk }: { t: Strings; language: Language; onBack: () => void; onAsk: (words: string) => void }) {
  const n = t.networks;
  const [mine, setMine] = useState<MomoNetwork | null>(() => savedNetwork.get());
  const [tab, setTab] = useState<MomoNetwork>(() => savedNetwork.get() ?? "mtn");
  const [open, setOpen] = useState<string | null>(null);
  // Once the person's network is linked, only it is shown; the others are one tap away.
  const [showOthers, setShowOthers] = useState(false);
  const services = servicesFor(tab);
  const lang = language === "tw" ? "tw" : "en";

  return (
    <div className="flex h-full flex-col bg-canvas">
      <header className="flex items-center gap-2 px-3 pt-3 pb-2">
        <button type="button" onClick={onBack} aria-label={t.accounts.back} className="grid size-12 place-items-center rounded-full hover:bg-line/60 focus-visible:outline-2 focus-visible:outline-accent">
          <ArrowLeft {...ICON} size={22} />
        </button>
        <h1 className="flex-1 text-[1.375rem] font-semibold">{n.title}</h1>
      </header>
      <main className="flex-1 overflow-y-auto px-5 pb-8">
        <p className="text-sm text-muted">{n.intro}</p>

        {mine && !showOthers ? (
          <button type="button" data-testid="network-others" onClick={() => setShowOthers(true)} className="mt-3 text-sm font-medium text-muted underline underline-offset-4 hover:text-ink">
            {n.others}
          </button>
        ) : (
        <div role="tablist" aria-label={n.title} className="mt-4 grid grid-cols-3 gap-1 rounded-full border border-line bg-surface p-1">
          {MOMO_NETWORKS.map((k) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={tab === k}
              data-testid={`network-tab-${k}`}
              onClick={() => {
                setTab(k);
                setOpen(null);
              }}
              className={`min-h-11 rounded-full px-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-accent ${
                tab === k ? "bg-brand text-white dark:bg-accent dark:text-brand" : "text-muted"
              }`}
            >
              {networkName(k)}
            </button>
          ))}
        </div>
        )}

        <div className="mt-4 flex items-center justify-between gap-3">
          <p className="font-semibold">{networkName(tab, true)}</p>
          {mine === tab ? (
            <span data-testid="network-mine" className="inline-flex items-center gap-1 rounded-full bg-success/15 px-3 py-1 text-sm text-success">
              <Check {...ICON} size={14} />
              {n.yours}
            </span>
          ) : (
            <button
              type="button"
              data-testid="network-use"
              onClick={() => {
                savedNetwork.set(tab);
                setMine(tab);
              }}
              className="min-h-11 rounded-full border border-line px-4 text-sm font-medium hover:border-accent focus-visible:outline-2 focus-visible:outline-accent"
            >
              {n.use(networkName(tab, true))}
            </button>
          )}
        </div>

        <ul className="mt-3 space-y-2" data-testid="network-services">
          {services.map((s) => {
            const key = `${tab}-${s.id}`;
            const expanded = open === key;
            return (
              <li key={key} className="rounded-2xl border border-line bg-surface">
                {s.code ? (
                  <>
                    <button
                      type="button"
                      aria-expanded={expanded}
                      onClick={() => setOpen(expanded ? null : key)}
                      className="flex min-h-14 w-full items-center justify-between gap-3 px-4 text-left focus-visible:outline-2 focus-visible:outline-accent"
                    >
                      <span className="font-medium">{n.services[s.id]}</span>
                      <span className="font-semibold tabular-nums text-brand dark:text-accent">{s.code}</span>
                    </button>
                    {expanded && (
                      <div className="px-4 pb-4 text-sm">
                        {s.steps[lang].length > 0 ? (
                          <ol className="list-decimal space-y-1 pl-5 text-muted">
                            {s.steps[lang].map((step, i) => (
                              <li key={i}>{step}</li>
                            ))}
                          </ol>
                        ) : (
                          <p className="text-muted">{n.followMenu(networkName(tab))}</p>
                        )}
                        <p className={`mt-2 text-xs ${s.source === "official" ? "text-success" : s.source === "owner" ? "text-warning" : "text-muted"}`}>{n.source[s.source](networkName(tab))}</p>
                        <div className="mt-3 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              // The chat uses this network for the request.
                              savedNetwork.set(tab);
                              setMine(tab);
                              onAsk(s.ask[lang]);
                            }}
                            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand px-4 font-medium text-white focus-visible:outline-2 focus-visible:outline-accent"
                          >
                            <MessageCircle {...ICON} size={16} />
                            {n.ask}
                          </button>
                          {s.id !== "cash" && (
                            <a href={telLink(s.code)} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line px-4 font-medium focus-visible:outline-2 focus-visible:outline-accent">
                              <Phone {...ICON} size={16} />
                              {t.voice.ussd.open(s.code)}
                            </a>
                          )}
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="px-4 py-3">
                    <p className="font-medium">{n.services[s.id]}</p>
                    <p className="text-sm text-muted">{n.notPublished(networkName(tab))}</p>
                  </div>
                )}
              </li>
            );
          })}
        </ul>

        <p className="mt-4 flex gap-2 text-xs text-muted">
          <ShieldCheck {...ICON} size={16} className="shrink-0 text-success" />
          {n.pin}
        </p>
      </main>
    </div>
  );
}
