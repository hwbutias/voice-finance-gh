import { useState } from "react";
import { ArrowLeft } from "lucide-react";
import { buildDisputeDossier } from "../../../src/dispute.js";
import { transition } from "../../../src/lifecycle.js";
import type { DemoDelayedTransfer } from "../demo";
import type { Strings } from "../i18n";
import { DossierSheet } from "./DossierSheet";
import { ICON } from "./icon";
import { ResultCard } from "./voice/ResultCard";

type Props = { item: DemoDelayedTransfer; t: Strings; onBack: () => void };

/** Details of a transaction from Recent activity: here, the delayed MoMo → bank transfer. */
export function TransactionDetailScreen({ item, t, onBack }: Props) {
  const [transaction, setTransaction] = useState(item.transaction);
  const [caseId, setCaseId] = useState<string | null>(null);
  const [dossierOpen, setDossierOpen] = useState(false);

  const dossier = buildDisputeDossier({
    transaction,
    source: item.source,
    destination: item.destination,
    callbacks: item.callbacks,
    dossierId: `DEMO-DOSSIER-${transaction.id}`,
    now: new Date(),
  });

  const submit = () => {
    const opened = transition(transaction, { type: "open_dispute" });
    if (!opened.ok) return;
    setTransaction(opened.transaction);
    setCaseId(`DEMO-CASE-${transaction.id.replace("TX-DEMO-", "")}`);
  };

  return (
    <div className="relative flex h-full flex-col bg-canvas">
      <header className="flex items-center gap-2 px-3 pt-3 pb-2">
        <button
          type="button"
          onClick={onBack}
          aria-label={t.dispute.back}
          className="grid size-12 place-items-center rounded-full hover:bg-line/60 focus-visible:outline-2 focus-visible:outline-accent"
        >
          <ArrowLeft {...ICON} size={22} />
        </button>
        <h1 className="flex-1 text-base font-semibold">{t.dispute.detailsTitle}</h1>
        <span className="mr-2 rounded-full border border-warning/40 px-2 py-0.5 text-[0.6875rem] font-semibold text-warning uppercase">
          {t.demoMode}
        </span>
      </header>
      <main className="flex-1 overflow-y-auto px-5 pt-2 pb-6">
        <ResultCard
          result={{ status: "pending", providerReference: transaction.providerReference, reason: null, retryAllowed: false }}
          prepared={null}
          transaction={transaction}
          t={t}
          route={item.route}
          onDossier={() => setDossierOpen(true)}
          disputeCaseId={caseId}
        />
      </main>
      {dossierOpen && dossier.ok && (
        <DossierSheet dossier={dossier.dossier} caseId={caseId} t={t} onSubmit={submit} onClose={() => setDossierOpen(false)} />
      )}
    </div>
  );
}
