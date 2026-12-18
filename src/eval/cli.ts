/**
 * npm run eval:understanding [-- options]
 *
 *   (no options)                 score today's keyword rules (free, no AI)
 *   --transcripts <file.csv>     score a speech service: `<case id>,<transcript>` per line
 *   --label <text>               name for the run in the report (e.g. the service's name)
 *   --out <file.md>              also write the report to a file
 *   --script                     print the reading list for recording speakers
 *   --ai claude --allow-ai-cost  score Claude instead of the keyword rules. Needs
 *                                ANTHROPIC_API_KEY and BOTH flags: it spends API credits
 *                                (one request per case).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createDemoInterpreter } from "../server/demo-interpreter.js";
import type { Interpreter } from "../server/assistant.js";
import { aiProblem, parseTranscripts, readingScript, report, runCases, type CaseFile } from "./understanding.js";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function interpreterFor(): Promise<{ interpreter: Interpreter; name: string }> {
  const ai = arg("ai");
  if (!ai) return { interpreter: createDemoInterpreter(), name: "Keyword rules (no AI, free)" };
  if (ai !== "claude") throw new Error(`Unknown --ai ${ai}. Only "claude" is wired in.`);
  const problem = aiProblem(process.argv, process.env);
  if (problem) throw new Error(problem);
  const { createClaudeInterpreter } = await import("../server/claude-interpreter.js");
  return { interpreter: createClaudeInterpreter(), name: "Claude" };
}

async function main() {
  const file = JSON.parse(readFileSync(new URL("../../../eval/understanding-cases.json", import.meta.url), "utf8")) as CaseFile;
  if (process.argv.includes("--script")) {
    process.stdout.write(readingScript(file));
    return;
  }
  const { interpreter, name } = await interpreterFor();
  const csv = arg("transcripts");
  const transcripts = csv ? parseTranscripts(readFileSync(csv, "utf8")) : undefined;
  const label = arg("label") ?? (transcripts ? `Speech transcripts (${csv}) → ${name}` : `Typed text → ${name}`);
  const run = await runCases(interpreter, file, label, transcripts);
  const text = `${report(run)}\n\n_Twi and mixed sentences are unreviewed drafts; check them with a native speaker before relying on these numbers._\n`;
  process.stdout.write(text);
  const out = arg("out");
  if (out) writeFileSync(out, text);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
