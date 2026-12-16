import { fileURLToPath } from "node:url";
import { defineConfig, type ProxyOptions } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

/**
 * "/api/..." goes to the local dev API server. When the app has no session of
 * its own (it hasn't signed in on the server), the proxy adds the dev token on
 * the way through, so that token never reaches the browser.
 */
const devToken = process.env.VF_DEV_TOKEN;
const api: Record<string, ProxyOptions> = {
  "/api": {
    target: process.env.VF_API_URL ?? "http://127.0.0.1:8787",
    rewrite: (path) => path.replace(/^\/api/, ""),
    configure: (proxy) => {
      proxy.on("proxyReq", (outgoing, incoming) => {
        if (devToken && !incoming.headers.authorization) outgoing.setHeader("authorization", `Bearer ${devToken}`);
      });
    },
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5173, proxy: api },
  // Two pages: the customer app, and the separate staff admin portal (ADMIN-001).
  build: { rolldownOptions: { input: { main: fileURLToPath(new URL("./index.html", import.meta.url)), admin: fileURLToPath(new URL("./admin.html", import.meta.url)) } } },
  preview: { proxy: api },
});
