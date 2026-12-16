import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Camera,
  CameraOff,
  ImageUp,
  QrCode,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import {
  buildMerchantQr,
  readMerchantQr,
  type MerchantQr,
  type QrError,
} from "../../../../src/qr.js";
import { merchantForQr, type Biller } from "../../../../src/billers.js";
import {
  cedis,
  formatCedis,
  pesewas,
  type Pesewas,
} from "../../../../src/money.js";
import type { Strings } from "../../i18n";
import type { QrPrefill } from "../../bills/store";
import { sameMerchantName } from "../../scan/names";
import { ICON } from "../icon";
import { BillPanel, type BillFromDocument } from "./BillPanel";

/** What "Continue to pay" hands to Bills: who, which reference, and the amount if the code set one. */
export type ScanResult = {
  reference: string;
  amount: Pesewas | null;
  qr: QrPrefill;
};

type Props = {
  t: Strings;
  onBack: () => void;
  onPay: (result: ScanResult) => void;
  /** IMG-001 part 2: a bill or invoice the user checked. */
  onPayBill: (bill: BillFromDocument) => void;
};

/** Fictional demo codes, built the same way a merchant's printed code is. */
const SAMPLES = {
  static: buildMerchantQr({
    merchantId: "804512",
    name: "Esi's Provisions",
    city: "Madina",
  }),
  dynamic: buildMerchantQr({
    merchantId: "804733",
    name: "Kofi's Chop Bar",
    city: "Osu",
    amount: pesewas(4550),
    reference: "INV-2041",
  }),
  mismatch: buildMerchantQr({
    merchantId: "805120",
    name: "Kumasi Mall Pharmacy",
    city: "Kumasi",
  }),
  unknown: buildMerchantQr({
    merchantId: "999999",
    name: "Unknown Shop",
    city: "Accra",
  }),
  // A real code for Esi with its amount changed afterwards: the check digits no longer match.
  damaged: buildMerchantQr({
    merchantId: "804512",
    name: "Esi's Provisions",
    amount: cedis(5),
  }).replace("54045.00", "54049.00"),
} as const;

type Read =
  | { kind: "error"; error: QrError }
  | { kind: "unsupported"; code: MerchantQr }
  | { kind: "ok"; code: MerchantQr; biller: Biller };

/** Read a code's text and look up its merchant. Code text is data: nothing in it is followed. */
export function interpretCode(text: string): Read {
  const read = readMerchantQr(text);
  if (!read.ok) return { kind: "error", error: read.error };
  const biller = merchantForQr(read.value.scheme, read.value.merchantId);
  return biller
    ? { kind: "ok", code: read.value, biller }
    : { kind: "unsupported", code: read.value };
}

type Detector = {
  detect: (
    source: CanvasImageSource | ImageBitmap,
  ) => Promise<Array<{ rawValue: string }>>;
};
const detectorClass = ():
  | (new (opts: { formats: string[] }) => Detector)
  | null =>
  (
    globalThis as {
      BarcodeDetector?: new (opts: { formats: string[] }) => Detector;
    }
  ).BarcodeDetector ?? null;

/** IMG-001: scan a merchant's QR code (camera, a photo, or pasted text), check it, then pay through Bills. */
export function ScanScreen({ t, onBack, onPay, onPayBill }: Props) {
  const s = t.scan;
  const [text, setText] = useState("");
  const [read, setRead] = useState<Read | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [cameraOn, setCameraOn] = useState(false);
  const [tab, setTab] = useState<"qr" | "bill">("qr");
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const Reader = detectorClass();

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setCameraOn(false);
  };
  useEffect(() => stopCamera, []);
  // Show what the code says straight away: it is below the buttons on a phone.
  useEffect(() => {
    if (read)
      resultRef.current?.scrollIntoView?.({
        block: "start",
        behavior: "smooth",
      });
  }, [read]);

  const show = (raw: string) => {
    setProblem(null);
    setText(raw);
    setRead(interpretCode(raw));
  };

  const startCamera = async () => {
    if (!Reader || !navigator.mediaDevices?.getUserMedia)
      return setProblem(s.noReader);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
      });
      streamRef.current = stream;
      setCameraOn(true);
      setProblem(null);
      const video = videoRef.current;
      if (!video) return;
      video.srcObject = stream;
      await video.play();
      const detector = new Reader({ formats: ["qr_code"] });
      const tick = async () => {
        if (!streamRef.current) return;
        const found = await detector.detect(video).catch(() => []);
        if (found[0]) {
          stopCamera();
          show(found[0].rawValue);
        } else setTimeout(() => void tick(), 300);
      };
      void tick();
    } catch {
      stopCamera();
      setProblem(s.noCamera);
    }
  };

  const fromPhoto = async (file: File | undefined) => {
    if (!file) return;
    if (!Reader) return setProblem(s.noReader);
    try {
      // Read on the device; the photo isn't kept or sent anywhere.
      const bitmap = await createImageBitmap(file);
      const found = await new Reader({ formats: ["qr_code"] }).detect(bitmap);
      bitmap.close();
      if (found[0]) show(found[0].rawValue);
      else setProblem(s.notFound);
    } catch {
      setProblem(s.notFound);
    }
  };

  const pay = (code: MerchantQr, biller: Biller) =>
    onPay({
      reference: code.reference ?? code.merchantId,
      amount: code.amount,
      qr: {
        billerId: biller.id,
        codeName: code.name,
        amountFixed: code.amount !== null,
      },
    });

  const button =
    "flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl border border-line bg-surface px-4 text-sm font-medium hover:border-accent focus-visible:outline-2 focus-visible:outline-accent";

  return (
    <div className="flex h-full flex-col bg-canvas">
      <header className="flex items-center gap-2 px-3 pt-3 pb-2">
        <button
          type="button"
          onClick={onBack}
          aria-label={t.accounts.back}
          className="grid size-12 place-items-center rounded-full hover:bg-line/60 focus-visible:outline-2 focus-visible:outline-accent"
        >
          <ArrowLeft {...ICON} size={22} />
        </button>
        <h1 className="flex-1 text-base font-semibold">{s.title}</h1>
      </header>
      <main className="flex-1 overflow-y-auto px-5 pb-8">
        <p className="rounded-xl border border-dashed border-line p-3 text-xs text-muted">
          {s.demo}
        </p>

        <div
          role="tablist"
          aria-label={s.title}
          className="mt-4 grid grid-cols-2 gap-1 rounded-2xl bg-line/50 p-1"
        >
          {(["qr", "bill"] as const).map((key) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => {
                stopCamera();
                setRead(null);
                setProblem(null);
                setTab(key);
              }}
              className={`min-h-11 rounded-xl text-sm font-medium focus-visible:outline-2 focus-visible:outline-accent ${tab === key ? "bg-surface shadow-sm" : "text-muted"}`}
            >
              {s.tabs[key]}
            </button>
          ))}
        </div>

        {tab === "bill" ? (
          <BillPanel t={t} Reader={Reader} onQr={show} onPay={onPayBill} />
        ) : (
          <>
            <section className="mt-4 space-y-2" aria-label={s.tabs.qr}>
              {cameraOn ? (
                <>
                  <video
                    ref={videoRef}
                    className="aspect-square w-full rounded-2xl bg-black object-cover"
                    muted
                    playsInline
                    aria-label={s.cameraHint}
                  />
                  <p className="text-sm text-muted">{s.cameraHint}</p>
                  <button type="button" className={button} onClick={stopCamera}>
                    <CameraOff {...ICON} size={18} /> {s.cameraStop}
                  </button>
                </>
              ) : (
                <>
                  <video ref={videoRef} hidden muted playsInline />
                  <button
                    type="button"
                    className={button}
                    onClick={() => void startCamera()}
                  >
                    <Camera {...ICON} size={18} /> {s.camera}
                  </button>
                </>
              )}
              <label className={`${button} cursor-pointer`}>
                <ImageUp {...ICON} size={18} /> {s.photo}
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={(e) => void fromPhoto(e.target.files?.[0])}
                />
              </label>
              <p className="text-xs text-muted">{s.photoHint}</p>
              {!Reader && <p className="text-xs text-muted">{s.noReader}</p>}
              {problem && (
                <p
                  role="alert"
                  className="rounded-xl border border-error/30 bg-error/5 p-3 text-sm text-error"
                >
                  {problem}
                </p>
              )}
            </section>

            <section className="mt-5">
              <label htmlFor="qr-text" className="text-sm font-medium">
                {s.paste}
              </label>
              <textarea
                id="qr-text"
                value={text}
                maxLength={1024}
                rows={3}
                onChange={(e) => setText(e.target.value)}
                className="mt-1 w-full rounded-xl border border-line bg-surface p-3 font-mono text-xs break-all"
              />
              <button
                type="button"
                className={`${button} mt-2`}
                disabled={!text.trim()}
                onClick={() => show(text.trim())}
              >
                <QrCode {...ICON} size={18} /> {s.read}
              </button>
            </section>

            <section className="mt-5" aria-labelledby="samples-title">
              <h2 id="samples-title" className="text-sm font-semibold">
                {s.samples}
              </h2>
              <ul className="mt-2 space-y-2">
                {(Object.keys(SAMPLES) as Array<keyof typeof SAMPLES>).map(
                  (key) => (
                    <li key={key}>
                      <button
                        type="button"
                        className={`${button} justify-start text-left`}
                        onClick={() => show(SAMPLES[key])}
                      >
                        {s.sample[key]}
                      </button>
                    </li>
                  ),
                )}
              </ul>
            </section>
          </>
        )}

        <div ref={resultRef} className="scroll-mt-4">
          {read && <Result read={read} t={t} onPay={pay} />}
        </div>
      </main>
    </div>
  );
}

function Result({
  read,
  t,
  onPay,
}: {
  read: Read;
  t: Strings;
  onPay: (code: MerchantQr, biller: Biller) => void;
}) {
  const s = t.scan;
  if (read.kind === "error")
    return (
      <p
        role="alert"
        className="mt-5 flex gap-2 rounded-2xl border border-error/30 bg-error/5 p-4 text-sm text-error"
      >
        <TriangleAlert {...ICON} size={18} className="shrink-0" />{" "}
        {s.errors[read.error]}
      </p>
    );
  if (read.kind === "unsupported")
    return (
      <p
        role="alert"
        className="mt-5 flex gap-2 rounded-2xl border border-error/30 bg-error/5 p-4 text-sm text-error"
      >
        <TriangleAlert {...ICON} size={18} className="shrink-0" />{" "}
        {s.unsupported}
      </p>
    );
  const { code, biller } = read;
  const matches = sameMerchantName(code.name, biller.name);
  const row = "flex justify-between gap-3 py-1.5 text-sm";
  return (
    <section
      aria-labelledby="scan-result"
      className="mt-5 rounded-2xl bg-surface p-4"
    >
      <h2 id="scan-result" className="text-sm font-semibold">
        {s.result}
      </h2>
      <dl className="mt-2 divide-y divide-line">
        <div className={row}>
          <dt className="text-muted">{s.pays}</dt>
          <dd className="text-right font-semibold">
            {biller.name}
            <span className="mt-0.5 flex items-center justify-end gap-1 text-xs font-normal text-success">
              <ShieldCheck {...ICON} size={14} /> {s.verified}
            </span>
          </dd>
        </div>
        <div className={row}>
          <dt className="text-muted">{s.nameOnCode}</dt>
          <dd className="text-right">{code.name}</dd>
        </div>
        {code.city && (
          <div className={row}>
            <dt className="text-muted">{s.city}</dt>
            <dd className="text-right">{code.city}</dd>
          </div>
        )}
        <div className={row}>
          <dt className="text-muted">{s.amount}</dt>
          <dd className="text-right">
            {code.amount !== null ? (
              formatCedis(code.amount)
            ) : (
              <span className="text-muted">{s.amountMissing}</span>
            )}
          </dd>
        </div>
        <div className={row}>
          <dt className="text-muted">{s.reference}</dt>
          <dd className="text-right font-mono">
            {code.reference ?? (
              <span className="font-sans text-muted">{s.none}</span>
            )}
          </dd>
        </div>
      </dl>
      {!matches && (
        <p
          role="alert"
          className="mt-3 flex gap-2 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm"
        >
          <TriangleAlert
            {...ICON}
            size={18}
            className="shrink-0 text-warning"
          />{" "}
          {t.bills.qr.nameDiffers(code.name, biller.name)}
        </p>
      )}
      <button
        type="button"
        onClick={() => onPay(code, biller)}
        className="mt-4 min-h-12 w-full rounded-2xl bg-accent px-4 text-sm font-semibold text-[#171C46] focus-visible:outline-2 focus-visible:outline-accent"
      >
        {s.continue}
      </button>
      <p className="mt-2 text-xs text-muted">{s.next}</p>
    </section>
  );
}
