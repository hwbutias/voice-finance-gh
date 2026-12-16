/**
 * Merchant payment QR codes (PRD IMG-001).
 *
 * GhQR, Ghana's interoperable QR (run by GhIPSS), follows the EMVCo
 * "merchant-presented" QR layout: a run of fields, each written as a 2-digit
 * ID, a 2-digit length and the value, ending in a CRC checksum. This module
 * reads that layout. It knows nothing about GhIPSS's own merchant-account
 * template (not published to us; it comes with participation), so it accepts
 * only the clearly-labelled DEMO scheme below, whose merchants are in the
 * demo directory (src/billers.ts). Any other scheme is "not supported yet".
 *
 * The code is untrusted data (PRD: treat uploaded instructions as untrusted):
 * nothing in it is followed as an instruction; it only supplies a merchant ID,
 * an amount and a reference, which are then checked like anything typed. The
 * name printed in the code is only compared with the merchant's registered
 * name: a different one is shown as a warning (a swapped sticker is a known scam).
 *
 *   00 payload format "01"        01 "11" static (you type the amount) / "12" dynamic (amount set)
 *   26..51 merchant account: sub-fields 00 scheme ID, 01 merchant ID
 *   52 category code              53 currency, "936" = Ghana cedi
 *   54 amount "12.50"             58 country "GH"     59 name     60 city
 *   62 extra data: 01 bill number, 05 reference       63 CRC-16/CCITT-FALSE over everything before its value
 */

import type { Pesewas } from "./money.js";

/** The demo scheme. A real GhQR scheme ID is added once the partner and template are confirmed. */
export const DEMO_QR_SCHEME = "GH.DEMO.QR";
export const MAX_QR_LENGTH = 512;

export type MerchantQr = {
  scheme: string;
  merchantId: string;
  /** The name printed in the code (unverified). */
  name: string;
  city: string | null;
  /** Set by a dynamic code; null means the payer types it. */
  amount: Pesewas | null;
  /** The bill or invoice number, or a reference label. */
  reference: string | null;
  dynamic: boolean;
};

export type QrError = "not_a_payment_code" | "damaged" | "not_cedis" | "not_ghana" | "bad_amount";
export type QrRead = { ok: true; value: MerchantQr } | { ok: false; error: QrError; message: string };

const fail = (error: QrError, message: string): QrRead => ({ ok: false, error, message });

type Fields = Map<string, string>;

/** "ID LL value" fields; null if the layout is broken. */
function fields(text: string): Fields | null {
  const out: Fields = new Map();
  let i = 0;
  while (i < text.length) {
    const id = text.slice(i, i + 2);
    const len = text.slice(i + 2, i + 4);
    if (!/^\d\d$/.test(id) || !/^\d\d$/.test(len)) return null;
    const value = text.slice(i + 4, i + 4 + Number(len));
    if (value.length !== Number(len) || out.has(id)) return null;
    out.set(id, value);
    i += 4 + Number(len);
  }
  return out;
}

/** CRC-16/CCITT-FALSE (poly 0x1021, start 0xFFFF), as 4 upper-case hex digits. */
export function crc16(text: string): string {
  let crc = 0xffff;
  for (const byte of new TextEncoder().encode(text)) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

/** Only plain printable text from a code is kept (no control characters, trimmed). */
const clean = (value: string | undefined, max = 60): string | null => {
  const v = value?.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, max);
  return v ? v : null;
};

export function readMerchantQr(raw: string): QrRead {
  const text = raw.trim();
  if (text.length === 0 || text.length > MAX_QR_LENGTH || !text.startsWith("000201")) {
    return fail("not_a_payment_code", "This isn't a merchant payment code.");
  }
  const f = fields(text);
  if (!f) return fail("damaged", "This code is damaged or incomplete. Ask the merchant for another one.");
  const crc = f.get("63");
  if (!crc || !text.endsWith(`6304${crc}`) || crc16(text.slice(0, -4)).toUpperCase() !== crc.toUpperCase()) {
    return fail("damaged", "This code is damaged or incomplete. Ask the merchant for another one.");
  }
  if (f.get("58") !== "GH") return fail("not_ghana", "This code is for a merchant outside Ghana.");
  if (f.get("53") !== "936") return fail("not_cedis", "This code isn't in Ghana cedis.");

  // The merchant account: the first template (26 to 51) with a scheme and merchant ID.
  let scheme: string | null = null;
  let merchantId: string | null = null;
  for (let id = 26; id <= 51 && !merchantId; id++) {
    const template = f.get(String(id));
    const sub = template ? fields(template) : null;
    if (sub?.get("00") && sub.get("01")) {
      scheme = clean(sub.get("00"), 40);
      merchantId = clean(sub.get("01"), 30);
    }
  }
  const name = clean(f.get("59"));
  if (!scheme || !merchantId || !/^[A-Za-z0-9-]+$/.test(merchantId) || !name) return fail("not_a_payment_code", "This code doesn't say which merchant to pay.");

  let amount: Pesewas | null = null;
  const typed = f.get("54");
  if (typed !== undefined) {
    if (!/^\d{1,9}(\.\d{1,2})?$/.test(typed)) return fail("bad_amount", "The amount in this code can't be read.");
    const [whole, part = ""] = typed.split(".");
    amount = (Number(whole) * 100 + Number(part.padEnd(2, "0"))) as Pesewas;
    if (amount <= 0) return fail("bad_amount", "The amount in this code can't be read.");
  }
  const extra = f.get("62") ? fields(f.get("62")!) : null;
  const reference = clean(extra?.get("01") ?? extra?.get("05"), 25);
  return {
    ok: true,
    value: {
      scheme,
      merchantId,
      name,
      city: clean(f.get("60")),
      amount,
      // References become part of the payment record: letters, digits and dashes only.
      reference: reference && /^[A-Za-z0-9-]+$/.test(reference) ? reference : null,
      dynamic: f.get("01") === "12",
    },
  };
}

/** Write a code (demo samples and tests). */
export function buildMerchantQr(q: { scheme?: string; merchantId: string; name: string; city?: string; amount?: Pesewas; reference?: string; currency?: string; country?: string }): string {
  const tlv = (id: string, value: string) => `${id}${String(value.length).padStart(2, "0")}${value}`;
  let body = tlv("00", "01") + tlv("01", q.amount !== undefined ? "12" : "11");
  body += tlv("26", tlv("00", q.scheme ?? DEMO_QR_SCHEME) + tlv("01", q.merchantId));
  body += tlv("52", "5411") + tlv("53", q.currency ?? "936");
  if (q.amount !== undefined) body += tlv("54", (q.amount / 100).toFixed(2));
  body += tlv("58", q.country ?? "GH") + tlv("59", q.name);
  if (q.city) body += tlv("60", q.city);
  if (q.reference) body += tlv("62", tlv("01", q.reference));
  body += "6304";
  return body + crc16(body);
}
