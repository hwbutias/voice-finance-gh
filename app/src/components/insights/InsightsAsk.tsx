import { useEffect, useRef, useState } from "react";
import { Mic, SendHorizontal } from "lucide-react";
import { parseInsightCommand } from "../../../../src/insight-commands.js";
import { answerInsightCommand, type InsightReply } from "../../insights/answers";
import type { InsightsBackend } from "../../insights/store";
import type { Language, Strings } from "../../i18n";
import { BrowserSpeech, hasVoiceConsent, MIN_CONFIDENCE, type SpeechInput } from "../../voice/speech";
import { canSayIn, repliesMuted, sayIn, type SpeechOutput } from "../../voice/voice-out";
import { ICON } from "../icon";

type Props = {
  store: InsightsBackend;
  t: Strings;
  language: Language;
  hidden: boolean;
  voice: SpeechOutput;
  onAction: (action: NonNullable<InsightReply["action"]>) => void;
  speech?: SpeechInput;
  /** Asked once on opening: a question handed over by the assistant. */
  question?: string | null;
};

/** Whether an answer may be read aloud: with a voice for the language (Twi: Khaya's), never while balances are hidden. */
export const maySpeak = (language: Language, hidden: boolean, voice: SpeechOutput) => !hidden && !repliesMuted() && canSayIn(voice, language);

/** While balances are hidden, amounts in an answer are masked too. */
export const maskAmounts = (text: string) => text.replace(/GH₵\s?-?[\d,]+(\.\d+)?/g, "GH₵ ••••••");

/** Ask about your money by typing or speaking (INS-001). Answers come from your own records. */
export function InsightsAsk({ store, t, language, hidden, voice, onAction, speech: speechIn, question = null }: Props) {
  const a = t.insights.ask;
  // The given microphone can change (Twi with Khaya switches on once the server answers).
  const [browserSpeech] = useState<SpeechInput>(() => new BrowserSpeech());
  const speech = speechIn ?? browserSpeech;
  const [text, setText] = useState("");
  const [heard, setHeard] = useState<string | null>(null);
  const [reply, setReply] = useState<InsightReply | null>(null);
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState(false);
  const canListen = speech.available && hasVoiceConsent();
  const asked = useRef<string | null>(null);
  useEffect(() => {
    if (question && asked.current !== question) {
      asked.current = question;
      void run(question);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [question]);

  const run = async (words: string) => {
    const said = words.trim();
    if (!said || busy) return;
    setHeard(said);
    setText("");
    setBusy(true);
    const command = parseInsightCommand(said);
    const data = command.kind === "unknown" || command.kind === "statement" ? null : await store.periodData(command.period);
    setBusy(false);
    const answer = answerInsightCommand(command, data, t);
    setReply(answer);
    if (answer.speak && maySpeak(language, hidden, voice)) sayIn(voice, answer.speak, language);
    if (answer.action) onAction(answer.action);
  };

  const listen = async () => {
    voice.stop();
    setListening(true);
    const result = await speech.listen((partial) => setText(partial));
    setListening(false);
    if (result.ok && (result.confidence === null || result.confidence >= MIN_CONFIDENCE)) void run(result.text);
  };

  return (
    <section aria-label={a.label} className="mx-5 mt-3 rounded-2xl glass p-3">
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void run(text);
        }}
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={listening ? a.listening : a.placeholder}
          aria-label={a.label}
          maxLength={200}
          className="min-h-11 min-w-0 flex-1 rounded-xl border border-line bg-canvas px-3 text-sm text-ink"
        />
        {canListen && (
          <button type="button" onClick={() => void listen()} aria-label={a.listen} aria-pressed={listening} className="grid size-11 shrink-0 place-items-center rounded-full border border-line text-ink">
            <Mic {...ICON} size={18} />
          </button>
        )}
        <button type="submit" aria-label={a.send} disabled={busy} className="grid size-11 shrink-0 place-items-center rounded-full bg-brand text-white disabled:opacity-50 dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]">
          <SendHorizontal {...ICON} size={18} />
        </button>
      </form>
      {reply ? (
        <div className="mt-3 space-y-1.5 text-sm" aria-live="polite">
          {heard && <p className="text-muted">“{heard}”</p>}
          <p role="status" className="money rounded-xl bg-canvas px-3 py-2">
            {hidden ? maskAmounts(reply.text) : reply.text}
          </p>
        </div>
      ) : (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {a.examples.map((example) => (
            <button key={example} type="button" onClick={() => void run(example)} className="rounded-full border border-line px-3 py-1.5 text-left text-xs text-muted hover:text-ink">
              {example}
            </button>
          ))}
        </div>
      )}
      {language !== "en" && !canSayIn(voice, language) && <p className="mt-2 text-xs text-muted">{t.insights.notSpokenTwi}</p>}
      {canSayIn(voice, language) && hidden && <p className="mt-2 text-xs text-muted">{t.insights.hiddenNotSpoken}</p>}
    </section>
  );
}
