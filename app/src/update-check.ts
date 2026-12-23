/**
 * New version available. Android keeps the app open in the background, so "close and reopen"
 * often shows the same old page. When the app comes back to the screen (and every 10 minutes),
 * it asks the server for the live build's id (/version.json, written by the build). If it's
 * newer, a small bar offers "Update ready · Tap to refresh". It never reloads by itself, so
 * nothing the person is in the middle of (a payment, a menu) is lost.
 */
declare const __BUILD__: string;

export type FetchBuild = () => Promise<string | null>;

const fetchLiveBuild: FetchBuild = async () => {
  try {
    const answer = await fetch("/version.json", { cache: "no-store" });
    if (!answer.ok) return null;
    const body = (await answer.json()) as { build?: unknown };
    return typeof body.build === "string" ? body.build : null;
  } catch {
    return null;
  }
};

/** True when the server has a different build from the one running here. */
export async function newerBuildLive(running: string, fetchBuild: FetchBuild = fetchLiveBuild): Promise<boolean> {
  const live = await fetchBuild();
  return live !== null && live !== running;
}

function showBar(label: string): void {
  if (document.getElementById("update-ready")) return;
  const bar = document.createElement("button");
  bar.id = "update-ready";
  bar.type = "button";
  bar.dataset.testid = "update-ready";
  bar.textContent = label;
  bar.className =
    "fixed left-1/2 top-3 z-[100] -translate-x-1/2 rounded-full bg-accent px-4 py-2.5 text-sm font-semibold text-[#0b1033] shadow-lg focus-visible:outline-2";
  bar.addEventListener("click", () => window.location.reload());
  document.body.appendChild(bar);
}

/** Start checking (the real app only; the development server has no /version.json). */
export function installUpdateCheck(): void {
  if (typeof __BUILD__ === "undefined") return;
  const running = __BUILD__;
  let last = 0;
  const check = () => {
    if (Date.now() - last < 30_000) return;
    last = Date.now();
    const tw = localStorage.getItem("lang") === "tw";
    void newerBuildLive(running).then((newer) => {
      if (newer) showBar(tw ? "Nsakraeɛ foforɔ wɔ hɔ · Mia na bue bio" : "Update ready · Tap to refresh");
    });
  };
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") check();
  });
  window.addEventListener("focus", check);
  setInterval(check, 10 * 60_000);
}
