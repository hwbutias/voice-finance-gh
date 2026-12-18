import { LIVE } from "../live";
import { DemoBadge } from "./DemoBadge";
import { useState } from "react";
import { createPortal } from "react-dom";
import { CircleCheck, Download, ReceiptText, Share2 } from "lucide-react";
import { formatCedis, pesewas } from "../../../src/money.js";
import type { Receipt } from "../../../src/receipts.js";
import { formatTime, type Strings } from "../i18n";
import { ICON } from "./icon";
import { Money } from "./Money";

const when = (iso: string) =>
  `${new Intl.DateTimeFormat("en-GH", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Accra" }).format(new Date(iso))}, ${formatTime(iso)}`;

/** The receipt's lines, in order: shown on screen and written into the shared or downloaded text. */
export function receiptLines(r: Receipt, t: Strings): [string, string][] {
  const x = t.receipt;
  const maskedLabel = r.kind === "bill" ? x.reference : r.kind === "bank_transfer" ? x.account : x.number_phone;
  const viaLabel = r.kind === "bill" ? x.biller : r.kind === "bank_transfer" ? x.bank : x.network;
  const toLabel = r.kind === "cash_out" ? x.cashFrom : r.kind === "cash_in" ? x.cashBy : x.to;
  const lines: Array<[string, string | null | undefined]> = [
    [x.number, r.number],
    [x.date, when(r.completed_at)],
    [x.amount, formatCedis(pesewas(r.amount_minor))],
    [x.fee, formatCedis(pesewas(r.fee_minor))],
    [x.total, formatCedis(pesewas(r.total_minor))],
    [toLabel, r.to.name],
    [maskedLabel, r.to.masked],
    [viaLabel, r.to.via],
    [x.bundle, r.bill?.bundle_label],
    [x.token, r.bill?.token],
    [r.kind === "cash_in" ? x.intoWallet : x.from, r.from ? `${r.from.name} · ${r.from.masked}` : null],
    [x.agentCode, r.cash?.agent_code],
    [x.agentArea, r.cash?.agent_area],
    [x.yourReference, r.cash?.customer_reference],
    [x.providerReference, r.provider_reference],
    [x.transaction, r.transaction_id],
  ];
  return lines.filter((l): l is [string, string] => typeof l[1] === "string" && l[1] !== "");
}

export function receiptText(r: Receipt, t: Strings, live: boolean = LIVE): string {
  // Real mode: a real receipt, with no demo marks.
  const title = live ? t.receipt.title : `${t.receipt.title} · DEMO`;
  return [title, t.receipt.paid, "", ...receiptLines(r, t).map(([k, v]) => `${k}: ${v}`), "", ...(live ? [] : [t.receipt.demoNote]), t.receipt.pinNote].join("\n");
}

type Props = { receipt: Receipt; t: Strings; hidden?: boolean; onClose: () => void };

/** A successful payment's receipt (PRD TXN-07, BILL-05), with share and download (spec: success receipt). */
export function ReceiptSheet({ receipt, t, hidden = false, onClose }: Props) {
  const [notice, setNotice] = useState<string | null>(null);
  const x = t.receipt;
  const text = receiptText(receipt, t);

  const share = async () => {
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({ title: `${x.title} ${receipt.number}`, text });
        return;
      }
      await navigator.clipboard.writeText(text);
      setNotice(x.copied);
    } catch (error) {
      // The user closing the share menu is not a failure.
      if (!(error instanceof DOMException && error.name === "AbortError")) setNotice(x.shareFailed);
    }
  };

  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${receipt.number}.txt`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const button =
    "flex min-h-12 flex-1 items-center justify-center gap-2 rounded-2xl glass px-4 font-medium hover:border-accent focus-visible:outline-2 focus-visible:outline-accent";

  return (
    <div className="absolute inset-0 z-30 flex items-end bg-black/40" role="dialog" aria-modal="true" aria-labelledby="receipt-title">
      <div className="flex max-h-[94%] w-full flex-col rounded-t-[24px] bg-surface">
        <div className="flex items-center gap-2 px-5 pt-5">
          <ReceiptText {...ICON} size={20} />
          <h2 id="receipt-title" className="flex-1 text-lg font-semibold">
            {x.title}
          </h2>
          <DemoBadge label={t.demoMode} />
        </div>

        <div className="flex-1 overflow-y-auto px-5 pt-3 pb-4">
          <div className="rounded-2xl border border-line bg-canvas p-4 text-center">
            <span className="mx-auto grid size-12 place-items-center rounded-full bg-success/10 text-success">
              <CircleCheck {...ICON} size={28} />
            </span>
            <p className="mt-2 text-sm font-medium text-success">{x.paid}</p>
            <p className="mt-1 text-[1.75rem] font-bold">
              <Money amount={pesewas(receipt.total_minor)} hidden={hidden} />
            </p>
            <p className="money text-xs text-muted">{receipt.number}</p>
          </div>

          <dl className="mt-3 divide-y divide-line">
            {receiptLines(receipt, t).map(([label, value]) => (
              <div key={label} className="flex items-start justify-between gap-4 py-2">
                <dt className="text-sm text-muted">{label}</dt>
                <dd className="money text-right text-sm font-medium break-all">{hidden && /GH₵/.test(value) ? "GH₵ ••••" : value}</dd>
              </div>
            ))}
          </dl>
          {!LIVE && <p className="mt-3 text-xs text-muted">{x.demoNote}</p>}
          <p className={`${LIVE ? "mt-3" : "mt-1"} text-xs text-muted`}>{x.pinNote}</p>
          {notice && (
            <p role="status" className="mt-3 text-sm">
              {notice}
            </p>
          )}
        </div>

        <div className="space-y-2 border-t border-line px-5 pt-3 pb-[max(env(safe-area-inset-bottom),16px)]">
          <div className="flex gap-2">
            <button type="button" onClick={() => void share()} className={button}>
              <Share2 {...ICON} size={18} />
              {x.share}
            </button>
            <button type="button" onClick={download} className={button}>
              <Download {...ICON} size={18} />
              {x.download}
            </button>
          </div>
          <button type="button" onClick={onClose} className="min-h-12 w-full rounded-2xl bg-brand font-medium text-white dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]">
            {x.close}
          </button>
        </div>
      </div>
    </div>
  );
}

/** "View receipt": loads it, then shows it; says so if it isn't issued yet. */
export function ReceiptButton({ load, t, hidden = false, className }: { load: () => Promise<Receipt | null>; t: Strings; hidden?: boolean; className?: string }) {
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "missing">("idle");
  const open = async () => {
    setState("loading");
    const r = await load().catch(() => null);
    setReceipt(r);
    setState(r ? "idle" : "missing");
  };
  return (
    <>
      <button
        type="button"
        disabled={state === "loading"}
        onClick={() => void open()}
        className={
          className ??
          "flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl glass px-4 font-medium hover:border-accent focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50"
        }
      >
        <ReceiptText {...ICON} size={18} />
        {state === "loading" ? t.receipt.loading : t.receipt.view}
      </button>
      {state === "missing" && (
        <p role="status" className="text-sm text-muted">
          {t.receipt.notReady}
        </p>
      )}
      {/* Over the whole app frame, not inside whatever scrolls around the button. */}
      {receipt && createPortal(<ReceiptSheet receipt={receipt} t={t} hidden={hidden} onClose={() => setReceipt(null)} />, document.getElementById("app-frame") ?? document.body)}
    </>
  );
}
