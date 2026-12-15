// Starts the dev API server and the prototype together, sharing a fresh
// sign-in token that only the two local processes know.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";

const env = { ...process.env, VF_DEV_TOKEN: process.env.VF_DEV_TOKEN ?? randomBytes(24).toString("hex") };
const children = ["api", "dev"].map((script) =>
  spawn("npm", ["run", script], { env, stdio: "inherit", shell: process.platform === "win32" }),
);
const stop = () => children.forEach((child) => child.kill());
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
children.forEach((child) =>
  child.on("exit", (code) => {
    stop();
    process.exitCode = code ?? 0;
  }),
);
