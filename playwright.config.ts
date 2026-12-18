/**
 * Browser tests of the main flows (PRD testing: E2E). `npm run e2e`.
 *
 * Starts its own servers on ports of their own, so a running `npm run dev:full` is not touched:
 *  - the dev API (8797) on a fresh, temporary database, with simulated providers only
 *    (MTN sandbox keys are blanked: no outside service is called, no cost);
 *  - the prototype app (5179), signed in to that API through the dev proxy;
 *  - the hosted test site (4309) as `npm start` runs it, behind a site password;
 *  - a stand-in for Khaya AI's speech API (8798), so Twi speech is tested without calling Khaya;
 *  - real mode (4310): the real-mode API and app, with stand-ins only for SMS and one provider.
 * `npm run e2e` compiles the server first. First time on a new machine: `npx playwright install chromium`.
 */
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig, devices } from "@playwright/test";

export const API = "http://127.0.0.1:8797";
export const DEV_TOKEN = "e2e-dev-token-0123456789abcdef01234567";
export const SITE_PASSWORD = "e2e-site-password-123";
/** Real mode: the real-mode API and app, with stand-ins only for SMS and one provider (e2e/live-server.mjs). */
export const LIVE_SITE = "http://localhost:4310";

const run = `${Date.now()}`;
// No MTN keys: everything is simulated. No AI key: the free keyword rules understand requests.
const offline = { MOMO_COLLECTION_KEY: "", MOMO_DISBURSEMENT_KEY: "", ANTHROPIC_API_KEY: "", KHAYA_API_KEY: "", ABENA_API_KEY: "" };
/** The stand-in for Khaya AI's speech API (Twi speech): the real one is never called. */
export const FAKE_KHAYA = "http://127.0.0.1:8798";

export default defineConfig({
  testDir: "e2e",
  // One database is shared, so the flows run one at a time, in file order.
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  retries: 0,
  reporter: [["list"]],
  use: { ...devices["Desktop Chrome"], viewport: { width: 420, height: 900 }, trace: "off" },
  projects: [
    { name: "app", testIgnore: /(site|live)\.spec\.ts/, use: { baseURL: "http://localhost:5179" } },
    { name: "site", testMatch: /site\.spec\.ts/, use: { baseURL: "http://localhost:4309" } },
    { name: "live", testMatch: /live\.spec\.ts/, use: { baseURL: LIVE_SITE } },
  ],
  webServer: [
    {
      command: "node e2e/fake-khaya.mjs",
      url: `${FAKE_KHAYA}/healthz`,
      env: { PORT: "8798", KHAYA_TEXT: "Me sika sɛn?" },
      timeout: 30_000,
      reuseExistingServer: false,
    },
    {
      command: "node dist/src/server/main.js",
      url: `${API}/assistant/status`,
      env: { ...offline, PORT: "8797", VF_DB: join(tmpdir(), `vf-e2e-api-${run}.db`), VF_DEV_TOKEN: DEV_TOKEN, KHAYA_API_KEY: "e2e-khaya-key", KHAYA_ASR_URL: `${FAKE_KHAYA}/asr/v1`, KHAYA_TTS_URL: `${FAKE_KHAYA}/tts/v1` },
      // 401 without a token still counts as "up" for Playwright.
      timeout: 120_000,
      reuseExistingServer: false,
    },
    {
      command: "node_modules/.bin/vite --port 5179 --strictPort app",
      url: "http://localhost:5179",
      env: { VF_DEV_TOKEN: DEV_TOKEN, VF_API_URL: API },
      timeout: 60_000,
      reuseExistingServer: false,
    },
    {
      // The app as the hosted site serves it (starts on the server, not the in-browser demo).
      command: "VITE_DEFAULT_DATA=api node_modules/.bin/vite build app --logLevel warn && node dist/src/server/site.js",
      url: "http://localhost:4309/healthz",
      env: { ...offline, PORT: "4309", SITE_PASSWORD, VF_DB: join(tmpdir(), `vf-e2e-site-${run}.db`) },
      timeout: 180_000,
      reuseExistingServer: false,
    },
    {
      // Real mode: the app built with VITE_LIVE=1 into its own folder, so the test site's build is untouched.
      command: "VITE_LIVE=1 node_modules/.bin/vite build app --outDir dist-live --logLevel warn && node e2e/live-server.mjs",
      url: `${LIVE_SITE}/healthz`,
      env: { ...offline, PORT: "4310" },
      timeout: 180_000,
      reuseExistingServer: false,
    },
  ],
});
