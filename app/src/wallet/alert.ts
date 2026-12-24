/** The low-balance alert said in the chat (src/server/wallet.ts keeps it). */
/** "Tell me when my balance is below 20 cedis", "my balance alert", "remove my balance alert". */
export function balanceAlertIn(words: string): { set: number } | { remove: true } | { show: true } | null {
  const w = words.trim();
  if (/\b(?:remove|delete|stop|cancel|turn\s+off|clear)\b.*\b(?:balance\s+alert|low[-\s]balance)/i.test(w)) return { remove: true };
  if (/^(?:show\s+|what\s+is\s+)?my\s+(?:low[-\s])?balance\s+alert\??$/i.test(w)) return { show: true };
  const set = /\b(?:tell|alert|warn|notify|remind|let)\b.*\bbalance\b.*\b(?:below|under|less\s+than|lower\s+than|drops?\s+(?:below|under)|goes\s+(?:below|under)|falls?\s+(?:below|under))\s*(?:gh₵|ghs|₵)?\s*(\d{1,7}(?:\.\d{1,2})?)|\blow[-\s]balance\s+alert\s+(?:of\s+|at\s+)?(?:gh₵|ghs|₵)?\s*(\d{1,7}(?:\.\d{1,2})?)/i.exec(w);
  const n = set ? Number(set[1] ?? set[2]) : NaN;
  return Number.isFinite(n) && n > 0 ? { set: Math.round(n * 100) } : null;
}
