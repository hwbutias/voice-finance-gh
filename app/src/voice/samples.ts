/**
 * Scripted demo phrases. There is no real speech recognition or AI yet, so
 * each phrase comes with the structured intent an AI model would return.
 * That intent still goes through the real validator (src/intent.ts).
 */

export type Sample = {
  id: string;
  /** What the user "says". */
  utterance: string;
  language: "en" | "tw" | "mixed";
  /** The AI's proposed intent (raw, untrusted). */
  aiOutput: unknown;
};

const base = { intent: "money_transfer", currency: "GHS", status: "draft" } as const;

export const SAMPLES: readonly Sample[] = [
  {
    id: "send-ama",
    utterance: "Send Ama 100 cedis",
    language: "en",
    aiOutput: { ...base, language: "en", amount_minor: 10_000, recipient: { type: "contact_name", name: "Ama" } },
  },
  {
    id: "code-switch",
    utterance: "Mɛpɛ sɛ me sendi Ama fifty cedis",
    language: "mixed",
    aiOutput: { ...base, language: "mixed", amount_minor: 5_000, recipient: { type: "contact_name", name: "Ama" } },
  },
  {
    id: "unsaved-number",
    utterance: "Send 100 cedis to 055 880 0487",
    language: "en",
    aiOutput: {
      ...base,
      language: "en",
      amount_minor: 10_000,
      recipient: { type: "phone_number", phone_number: "055 880 0487" },
    },
  },
];
