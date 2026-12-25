/**
 * The network of a SIM, read from the SIM itself (Android: carrier code and name), never guessed
 * from a phone number. 620-01 is MTN and 620-02 Telecel (formerly Vodafone), as every source
 * lists; AT only from the SIM's own carrier name ("AT", "AirtelTigo"), because the published
 * code tables disagree on AT's codes. Anything else: null, and the person chooses.
 */
export type SimCard = { slot?: number; subscriptionId?: number; carrierName?: string | null; mccmnc?: string | null; number?: string | null; isDefaultVoice?: boolean };
export type SimNetwork = "mtn" | "telecel" | "at";

export function networkFromSim(sim: SimCard): SimNetwork | null {
  const code = (sim.mccmnc ?? "").replace(/\D/g, "");
  if (code === "62001") return "mtn";
  if (code === "62002") return "telecel";
  const name = (sim.carrierName ?? "").toLowerCase();
  if (/\bmtn\b/.test(name)) return "mtn";
  if (/telecel|vodafone/.test(name)) return "telecel";
  if (/\bat\b|airteltigo|airtel|tigo/.test(name)) return "at";
  return null;
}

/** The SIMs the phone reports (Android app, newer versions); [] elsewhere. */
export function simCardsFrom(native: unknown): SimCard[] {
  try {
    const fn = (native as { simCards?: () => string } | null)?.simCards;
    if (typeof fn !== "function") return [];
    const list = JSON.parse(fn.call(native)) as unknown;
    return Array.isArray(list) ? (list as SimCard[]) : [];
  } catch {
    return [];
  }
}

const digits9 = (n: string | null | undefined) => (n ?? "").replace(/\D/g, "").slice(-9);

/**
 * The MoMo SIM to suggest: the one whose number is the person's own (their sign-in number), else
 * the default calling SIM, else the first with a known network.
 */
export function suggestedSim(sims: readonly SimCard[], ownNumber: string | null = null): { network: SimNetwork; number: string | null; subscriptionId?: number } | null {
  const known = sims.map((s) => ({ s, network: networkFromSim(s) })).filter((x): x is { s: SimCard; network: SimNetwork } => x.network !== null);
  const own = digits9(ownNumber);
  const pick = (own.length === 9 ? known.find((x) => digits9(x.s.number) === own) : undefined) ?? known.find((x) => x.s.isDefaultVoice) ?? known[0];
  return pick ? { network: pick.network, number: pick.s.number?.trim() || null, ...(pick.s.subscriptionId !== undefined ? { subscriptionId: pick.s.subscriptionId } : {}) } : null;
}
