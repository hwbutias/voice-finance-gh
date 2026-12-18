/** deploy/ holds copies of the guides' server files: they must stay identical to the guides. */
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const guides = ["docs/DEPLOY-GHANA.md", "docs/GO-LIVE.md"].map((p) => readFileSync(p, "utf8")).join("\n");

describe("deploy/ server files", () => {
  const files = readdirSync("deploy").filter((f) => f !== "README.md");
  it.each(files)("%s is written in the guides exactly as in deploy/", (file) => {
    const content = readFileSync(`deploy/${file}`, "utf8");
    expect(content.length).toBeGreaterThan(20);
    expect(guides).toContain("```" + (file.endsWith(".example") ? "ini" : file === "Caddyfile" ? "" : "ini") + "\n" + content + "```");
  });
  it("holds no secret values", () => {
    for (const file of files) expect(readFileSync(`deploy/${file}`, "utf8")).not.toMatch(/^(HUBTEL_API_KEY|HUBTEL_SMS_CLIENT_SECRET|VF_BACKUP_KEY|VAPID_PRIVATE_KEY)=\S/m);
  });
});
