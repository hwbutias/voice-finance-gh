/**
 * Settings templates and the guides' settings blocks may only name settings the code reads, so
 * nobody sets a name that is silently ignored.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}
const code = [...files("src"), ...files("app/src")].map((f) => readFileSync(f, "utf8")).join("\n");
const read = new Set([...code.matchAll(/env(?:\.|\[")([A-Z][A-Z0-9_]+)/g)].map((m) => m[1]!));
/** Read by Node.js itself, not by our code. */
const NODE = new Set(["NODE_ENV", "NODE_USE_ENV_PROXY"]);

const namesIn = (text: string) => [...text.matchAll(/^([A-Z][A-Z0-9_]+)=/gm)].map((m) => m[1]!);
const iniBlocks = (doc: string) => [...readFileSync(doc, "utf8").matchAll(/```ini\n([\s\S]*?)```/g)].map((m) => m[1]!).join("\n");

describe("setting names", () => {
  const sources: Record<string, string> = {
    ".env.example": readFileSync(".env.example", "utf8"),
    "deploy/voice-finance.env.example": readFileSync("deploy/voice-finance.env.example", "utf8"),
    "docs/GO-LIVE.md settings": iniBlocks("docs/GO-LIVE.md"),
    "docs/DEPLOY-GHANA.md settings": iniBlocks("docs/DEPLOY-GHANA.md"),
  };
  it.each(Object.keys(sources))("%s names only settings the code reads", (name) => {
    const names = namesIn(sources[name]!).filter((n) => !NODE.has(n));
    expect(names.length).toBeGreaterThan(0);
    expect(names.filter((n) => !read.has(n))).toEqual([]);
  });
  it(".env.example, deploy/ and GO-LIVE step 3 list the same settings", () => {
    const golive = readFileSync("docs/GO-LIVE.md", "utf8").match(/## 3\. Settings[\s\S]*?```ini\n([\s\S]*?)```/)![1]!;
    expect(namesIn(sources[".env.example"]!)).toEqual(namesIn(golive));
    expect(namesIn(sources["deploy/voice-finance.env.example"]!)).toEqual(namesIn(golive));
  });
  it("the real-mode template has every Hubtel setting the server checks", () => {
    const live = readFileSync("src/server/live.ts", "utf8");
    const checked = [...live.matchAll(/"(HUBTEL_[A-Z_]+)"/g)].map((m) => m[1]!).filter((n) => n !== "HUBTEL_CALLBACK_IPS");
    for (const n of checked) expect(namesIn(sources[".env.example"]!), n).toContain(n);
  });
});
