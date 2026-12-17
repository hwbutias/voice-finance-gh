/** `npm run twi:export` and `npm run twi:check -- <sheet.csv>` (run through scripts/twi-review.mjs). */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { packRows } from "./pack";
import { TW_REVIEW } from "./tw-review";
import { checkSheet, toCsv, type Finding } from "./twi";

export async function main(args: string[], repo: string): Promise<number> {
  const [command, file] = args;
  const rows = packRows();
  if (command === "export") {
    const out = resolve(repo, file ?? "docs/twi-review/twi-review.csv");
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, toCsv(rows, TW_REVIEW));
    const by = (k: string) => rows.filter((r) => r.kind === k).length;
    const done = new Set([...TW_REVIEW.approved, ...Object.keys(TW_REVIEW.changed)]).size;
    console.log(`Wrote ${out}\n${rows.length} rows: ${by("text")} plain text, ${by("template")} with gaps, ${by("developer")} examples for a developer. Reviewed so far: ${done}.`);
    return 0;
  }
  if (command === "check" && file) {
    const result = checkSheet(readFileSync(resolve(file), "utf8"), rows, new Date().toISOString().slice(0, 10), TW_REVIEW);
    const say = (level: Finding["level"], title: string) => {
      const list = result.findings.filter((f) => f.level === level);
      if (list.length) console.log(`\n${title} (${list.length}):\n` + list.map((f) => `  ${f.id}: ${f.message}`).join("\n"));
    };
    say("error", "Not applied");
    say("warning", "Applied, worth a second look");
    say("question", "Questions from the reviewer");
    say("developer", "For a developer to apply by hand");
    const c = result.counts;
    console.log(`\n${c.rows} rows read: ${c.approved} passed, ${c.changed} changed, ${c.questions} questions, ${c.forDeveloper} for a developer, ${c.untouched} not reviewed yet.`);
    if (args.includes("--write")) {
      // Earlier reviews stay unless this sheet says otherwise.
      const approved = [...new Set([...TW_REVIEW.approved.filter((id) => !(id in result.review.changed)), ...result.review.approved])].sort();
      const changed = { ...TW_REVIEW.changed, ...result.review.changed };
      for (const id of result.review.approved) delete changed[id];
      const out = resolve(repo, "app/src/review/tw-review.ts");
      writeFileSync(
        out,
        `// Written by \`npm run twi:check\` from a native speaker's review sheet. Edit with that, not by hand.\nimport type { TwiReview } from "./twi";\n\nexport const TW_REVIEW: TwiReview = ${JSON.stringify({ approved, changed, checkedAt: result.review.checkedAt }, null, 2)};\n`,
      );
      console.log(`Saved to ${out}. Run the tests, then look at the changed screens.`);
    } else console.log("Nothing saved. Add --write to put the changes into the app.");
    return result.findings.some((f) => f.level === "error") ? 1 : 0;
  }
  console.log("Usage: npm run twi:export [-- out.csv]  |  npm run twi:check -- sheet.csv [--write]");
  return 2;
}
