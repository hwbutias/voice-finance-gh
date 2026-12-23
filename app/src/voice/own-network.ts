/**
 * The network a person's OWN sign-in number most likely belongs to, from its prefix, only to
 * suggest it once ("Your MoMo is on MTN, right?"). It is never used without their yes: a number
 * moved to another network keeps its prefix. Never used for anyone they pay (the network's own
 * menu checks the recipient's name before the PIN).
 */
import type { MomoNetwork } from "./ussd";

const PREFIXES: Record<MomoNetwork, readonly string[]> = {
  mtn: ["024", "025", "053", "054", "055", "059"],
  telecel: ["020", "050"],
  at: ["026", "027", "056", "057"],
};

export function suggestOwnNetwork(national: string | null): MomoNetwork | null {
  if (!national || !/^0\d{9}$/.test(national)) return null;
  const prefix = national.slice(0, 3);
  for (const [net, list] of Object.entries(PREFIXES) as [MomoNetwork, readonly string[]][]) if (list.includes(prefix)) return net;
  return null;
}
