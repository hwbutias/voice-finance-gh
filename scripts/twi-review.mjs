// Runs app/src/review/cli.ts through Vite (the app's TypeScript, no extra tools).
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const repo = fileURLToPath(new URL("..", import.meta.url));
const server = await createServer({ root: `${repo}app`, configFile: false, server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
try {
  const { main } = await server.ssrLoadModule("/src/review/cli.ts");
  process.exitCode = await main(process.argv.slice(2), repo);
} finally {
  await server.close();
}
