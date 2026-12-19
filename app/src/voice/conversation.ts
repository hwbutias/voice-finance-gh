/**
 * Words that end a hands-free conversation (English and Twi), said on their own or nearly:
 * "stop", "bye", "thank you", "that's all", "gyae", "meda wo ase". A request that merely
 * contains one ("stop my rule") doesn't end it.
 */
export function endsConversation(text: string): boolean {
  const w = text.toLowerCase().replace(/[.!,?]/g, " ").replace(/\s+/g, " ").trim();
  return /^(ok(ay)? )?(stop|stop listening|bye|goodbye|good bye|thank you|thanks|that'?s all|that is all|no thanks|gyae|meda wo ase|medaase|due)( now| thanks| thank you| bye)?$/.test(w);
}
