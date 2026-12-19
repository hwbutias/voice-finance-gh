// Builds the Android app and puts it on the site's download link, only when it is signed with
// the pilot key (android/pilot-cert.sha256). A build signed with any other key would make
// every phone uninstall the app before updating, so it is refused instead of published.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const android = join(root, "android");
const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT ?? "/opt/android-sdk";
execFileSync("./gradlew", ["--no-daemon", "-q", "testDebugUnitTest", "assembleDebug"], { cwd: android, stdio: "inherit" });

const apk = join(android, "app/build/outputs/apk/debug/app-debug.apk");
const certs = execFileSync(join(sdk, "build-tools/35.0.0/apksigner"), ["verify", "--print-certs", apk], { encoding: "utf8" });
const signed = /certificate SHA-256 digest: ([0-9a-f]{64})/.exec(certs)?.[1];
const pinned = readFileSync(join(android, "pilot-cert.sha256"), "utf8").trim();
if (signed !== pinned) {
  console.error(
    `Not published: the APK is signed with ${signed ?? "an unknown key"}, not the pilot key ${pinned}.\n` +
      "Set VF_SIGNING_KEYSTORE_B64 (or VF_SIGNING_KEYSTORE_FILE) and VF_SIGNING_PASSWORD; see android/README.md, “Signing”.",
  );
  process.exit(1);
}
mkdirSync(join(root, "app/public/download"), { recursive: true });
copyFileSync(apk, join(root, "app/public/download/voice-finance.apk"));
console.log(`Published app/public/download/voice-finance.apk (pilot key ${pinned.slice(0, 12)}…).`);
