/**
 * IMG-001: does the name printed in a merchant's code fit the name the merchant
 * is registered under? Lenient on punctuation, case and a branch suffix
 * ("Esi's Provisions" fits "Esi's Provisions, Madina"); anything else is shown
 * as a warning, because a swapped QR sticker is a known scam.
 */
const words = (name: string) =>
  name
    .toLowerCase()
    .replace(/['’]s\b/g, "s")
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);

export function sameMerchantName(codeName: string, registered: string): boolean {
  const code = words(codeName);
  const reg = new Set(words(registered));
  return code.length > 0 && code.every((w) => reg.has(w));
}
