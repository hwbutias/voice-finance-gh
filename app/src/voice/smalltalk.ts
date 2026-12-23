/**
 * Everyday chat that isn't a money request: hello, thanks, how are you, who are you.
 *
 * Answered on the phone, without the assistant service, so it is instant and works
 * while the server is waking up. Only a message that is nothing but small talk
 * matches: "Hi, send Ama 20 cedis" is a request and goes to the assistant.
 */

export type SmallTalkTopic = "greeting" | "how_are_you" | "thanks" | "identity" | "goodbye" | "capabilities" | "frustrated" | "okay";

const PATTERNS: ReadonlyArray<[SmallTalkTopic, RegExp]> = [
  ["how_are_you", /^(?:(?:hi|hello|hey)\s+)?(?:how\s+are\s+(?:you|u)(?:\s+doing)?(?:\s+today)?|how(?:'s|\s+is)\s+(?:it\s+going|your\s+day|everything)|how\s+do\s+you\s+do|how\s+far|wo\s+ho\s+te\s+s[ɛe]n|[ɛe]te\s+s[ɛe]n|wo\s+ho\s+y[ɛe])$/],
  ["greeting", /^(?:hi+|hello+|hey+|hiya|yo|hola|greetings|good\s+(?:morning|afternoon|evening|day)|morning|afternoon|evening|maakye|maaha|maadwo|akwaaba|agoo)(?:\s+(?:there|friend|assistant|voice\s+finance|my\s+friend|bro|sis|boss|chief))?$/],
  ["thanks", /^(?:ok(?:ay)?\s+)?(?:thanks?(?:\s+(?:a\s+lot|so\s+much|very\s+much))?|thank\s+(?:you|u)(?:\s+(?:so|very)\s+much)?|thx|ty|cheers|medaase|meda\s+wo\s+ase|meda\s+w'ase)(?:\s+(?:bro|sis|boss|chief|friend|paa))?$/],
  ["identity", /^(?:who\s+are\s+(?:you|u)|what\s+are\s+(?:you|u)|what(?:'s|\s+is)\s+your\s+name|are\s+(?:you|u)\s+(?:a\s+)?(?:robot|bot|human|person|real|an?\s+ai|ai)|wo\s+din\s+de\s+s[ɛe]n|wo\s+ne\s+hwan)$/],
  ["goodbye", /^(?:ok(?:ay)?\s+)?(?:bye+|goodbye|good\s+night|see\s+(?:you|ya)(?:\s+later)?|later|talk\s+later|nante\s+yie|da\s+yie|yɛbɛhyia)$/],
  ["capabilities", /^(?:help|menu|options|what\s+can\s+(?:you|u)\s+do|what\s+do\s+you\s+do|how\s+(?:do\s+i|can\s+i)\s+use\s+(?:this|you|the\s+app)|show\s+me\s+what\s+you\s+can\s+do|boa\s+me|wobɛtumi\s+ayɛ\s+d[ɛe]n)$/],
  ["frustrated", /^(?:you\s+(?:don'?t|do\s+not|never)\s+understand(?:\s+me)?|(?:you(?:'re|\s+are)\s+)?(?:useless|stupid|dumb|not\s+helpful|not\s+working)|this\s+(?:is\s+)?(?:not\s+working|useless|rubbish)|wo\s+nte\s+ase)$/],
  ["okay", /^(?:ok(?:ay)?|k|cool|nice|great|good|alright|all\s+right|fine|wow|hmm+|ɛyɛ|ɛyɛ\s+papa|yoo)$/],
];

/** The topic, when the whole message is small talk; otherwise null. */
export function smallTalk(text: string): SmallTalkTopic | null {
  const t = text
    .trim()
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/[.!?,;:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (t === "" || t.length > 60 || /\d/.test(t)) return null;
  return PATTERNS.find(([, re]) => re.test(t))?.[0] ?? null;
}

/** Twi letters or common Twi greetings: answer in Twi. */
export function soundsTwi(text: string): boolean {
  return /[ɛɔ]|\b(maakye|maaha|maadwo|akwaaba|agoo|medaase|meda|nante|yie|wo ho|te sen|din de|boa me|nte ase|yoo)\b/i.test(text);
}

const ENGLISH = new Set(
  "the a an is are was were be been am i you he she it we they my your his her its our their this that these those of to in on at for with from by and or but not no yes do does did have has had can will would should could what which who when where why how there here all any some more most very just about into over than then so if as up out me him them us please thank thanks sorry okay ok".split(" "),
);

/**
 * Clearly English (an AI answer, an untranslated line): at least a third of the words are
 * common English words. Twi replies, even ones with no ɛ or ɔ, aren't.
 */
export function looksEnglish(text: string): boolean {
  if (/[ɛɔƐƆ]/.test(text)) return false;
  const words = text.toLowerCase().match(/[a-z']+/g) ?? [];
  if (words.length < 3) return false;
  return words.filter((w) => ENGLISH.has(w)).length / words.length >= 1 / 3;
}
