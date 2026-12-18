import { useRef, useState } from "react";
import { Mic, SendHorizontal } from "lucide-react";
import { parseAgentCommand } from "../../../../src/agent-commands.js";
import { answerAgentCommand, type AgentReply } from "../../agent/commands";
import type { AgentBackend } from "../../agent/store";
import type { Language, Strings } from "../../i18n";
import { BrowserSpeech, hasVoiceConsent, MIN_CONFIDENCE, type SpeechInput } from "../../voice/speech";
import { BrowserVoice, sayIn, type SpeechOutput } from "../../voice/voice-out";
import { ICON } from "../icon";

type Props = {
  store: AgentBackend;
  t: Strings;
  discreet: boolean;
  /** The app's language: answers are read aloud in it (Twi only with a Twi voice). */
  language: Language;
  onAction: (action: NonNullable<AgentReply["action"]>) => void;
  /** Tests and the prototype can pass their own; default: the browser's. */
  speech?: SpeechInput;
  voice?: SpeechOutput;
};

/**
 * Agent commands by typing or speaking (PRD §19.1). Answers come from the
 * agent's own records; nothing is sent to an AI service. In discreet mode
 * answers are text only.
 */
export function AgentAsk({ store, t, discreet, language, onAction, speech: speechIn, voice: voiceIn }: Props) {
  const a = t.agent.ask;
  // The given microphone can change (Twi with Khaya switches on once the server answers).
  const [browserSpeech] = useState<SpeechInput>(() => new BrowserSpeech());
  const speech = speechIn ?? browserSpeech;
  const [voice] = useState<SpeechOutput>(() => voiceIn ?? new BrowserVoice());
  const [text, setText] = useState("");
  const [heard, setHeard] = useState<string | null>(null);
  const [reply, setReply] = useState<AgentReply | null>(null);
  const [listening, setListening] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  // The microphone needs the consent given in the assistant (Profile can withdraw it).
  const canListen = speech.available && hasVoiceConsent();

  const run = async (words: string) => {
    const said = words.trim();
    if (!said) return;
    setHeard(said);
    setText("");
    const answer = await answerAgentCommand(parseAgentCommand(said), store, t, { discreet, now: new Date() });
    setReply(answer);
    if (answer.speak) sayIn(voice, answer.speak, language);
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
    <section aria-label={a.label} className="mx-5 mt-4 rounded-2xl glass p-3">
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void run(text);
        }}
      >
        <input
          ref={input}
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
        <button type="submit" aria-label={a.send} className="grid size-11 shrink-0 place-items-center rounded-full bg-brand text-white dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]">
          <SendHorizontal {...ICON} size={18} />
        </button>
      </form>
      {discreet && <p className="mt-2 text-xs text-muted">{a.textOnly}</p>}
      {reply ? (
        <div className="mt-3 space-y-1.5 text-sm" aria-live="polite">
          {heard && <p className="text-muted">“{heard}”</p>}
          <p role="status" className="money rounded-xl bg-canvas px-3 py-2">{reply.text}</p>
        </div>
      ) : (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {a.examples.map((example) => (
            <button key={example} type="button" onClick={() => void run(example)} className="rounded-full border border-line px-3 py-1.5 text-xs text-muted hover:text-ink">
              {example}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
