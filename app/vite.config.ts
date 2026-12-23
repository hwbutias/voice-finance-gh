import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin, type ProxyOptions } from "vite";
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

/**
 * Security review: a Content-Security-Policy in the built pages. Only this site's own
 * scripts run, and the page talks only to its own server, so injected text can't load
 * code or send data elsewhere. Not in development (Vite's dev server injects inline scripts).
 * Hosting must also send frame-ancestors 'none' and HSTS as headers (a <meta> can't).
 */
export const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "media-src 'self' blob:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join("; ");
const contentSecurityPolicy: Plugin = {
  name: "content-security-policy",
  apply: "build",
  transformIndexHtml: () => [{ tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: CSP }, injectTo: "head-prepend" }],
};

/**
 * The browser tab's title. The real-mode build (VITE_LIVE=1) is the real app, so its tab never
 * says "Prototype" or "Demo"; the product name is still a working name (docs/DECISIONS-NEEDED.md §10).
 */
export const LIVE_TITLE = "Voice Finance";
const liveTitle: Plugin = {
  name: "live-title",
  transformIndexHtml: (html) => (process.env.VITE_LIVE === "1" ? html.replace(/<title>[^<]*<\/title>/, `<title>${LIVE_TITLE}</title>`) : html),
};

/**
 * Reading a photo of a bill on the website (app/src/bills/photo/ocr.ts): the OCR engine
 * (tesseract.js, Apache-2.0) and its English data are served from this site under /ocr/, so the
 * photo never leaves the phone and the page still loads code only from itself. Downloaded only
 * when someone scans a bill.
 */
const need = createRequire(import.meta.url);
const OCR_FILES: Record<string, string> = {
  "ocr/worker.min.js": join(dirname(need.resolve("tesseract.js/package.json")), "dist/worker.min.js"),
  "ocr/eng.traineddata.gz": join(dirname(need.resolve("@tesseract.js-data/eng/package.json")), "4.0.0_best_int/eng.traineddata.gz"),
  ...Object.fromEntries(
    ["tesseract-core-lstm.wasm.js", "tesseract-core-simd-lstm.wasm.js", "tesseract-core-relaxedsimd-lstm.wasm.js"].map((f) => [`ocr/core/${f}`, join(dirname(need.resolve("tesseract.js-core/package.json")), f)]),
  ),
};
const ocrFiles: Plugin = {
  name: "ocr-files",
  generateBundle() {
    for (const [fileName, from] of Object.entries(OCR_FILES)) this.emitFile({ type: "asset", fileName, source: readFileSync(from) });
  },
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      const from = OCR_FILES[(req.url ?? "").replace(/^\//, "").split("?")[0]!];
      if (!from) return next();
      res.setHeader("content-type", from.endsWith(".js") ? "text/javascript" : "application/octet-stream");
      res.end(readFileSync(from));
    });
  },
};

/**
 * Each build's id, in the app (__BUILD__) and in /version.json, so an app left open (Android
 * keeps it in the background) can tell when a newer version is live and offer to refresh.
 */
const BUILD = process.env.VF_BUILD_ID ?? new Date().toISOString();
const buildId: Plugin = {
  name: "build-id",
  apply: "build",
  generateBundle() {
    this.emitFile({ type: "asset", fileName: "version.json", source: JSON.stringify({ build: BUILD }) });
  },
};

export default defineConfig({
  define: { __BUILD__: JSON.stringify(BUILD) },
  plugins: [react(), tailwindcss(), contentSecurityPolicy, liveTitle, ocrFiles, buildId],
  server: { port: 5173, proxy: api },
  // Two pages: the customer app, and the separate staff admin portal (ADMIN-001).
  // Plus the push service worker, at a fixed address (/sw.js) so a phone's subscription survives new builds.
  build: {
    rolldownOptions: {
      input: {
        main: fileURLToPath(new URL("./index.html", import.meta.url)),
        admin: fileURLToPath(new URL("./admin.html", import.meta.url)),
        // The pop-up assistant (Android: hold the power button).
        assist: fileURLToPath(new URL("./assist.html", import.meta.url)),
        sw: fileURLToPath(new URL("./src/sw.ts", import.meta.url)),
      },
      output: { entryFileNames: (chunk) => (chunk.name === "sw" ? "sw.js" : "assets/[name]-[hash].js") },
    },
  },
  preview: { proxy: api },
});
