import { defineConfig, type ProxyOptions } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

/**
 * "/api/..." goes to the local dev API server. The proxy adds the dev sign-in
 * token on the way through, so the token never reaches the browser.
 */
const api: Record<string, ProxyOptions> = {
  "/api": {
    target: process.env.VF_API_URL ?? "http://127.0.0.1:8787",
    rewrite: (path) => path.replace(/^\/api/, ""),
    headers: process.env.VF_DEV_TOKEN ? { authorization: `Bearer ${process.env.VF_DEV_TOKEN}` } : {},
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5173, proxy: api },
  preview: { proxy: api },
});
