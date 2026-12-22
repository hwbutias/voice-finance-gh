/**
 * Talking over the assistant: in a spoken conversation the microphone stays open while a reply is
 * read aloud, and the voice stops as soon as the person says something (session.ts ignores the
 * app's own voice heard back). On by default; Profile can turn it off for a phone that hears itself.
 */
const KEY = "talkOver";

export function talkOverOn(): boolean {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}

export function setTalkOver(on: boolean): void {
  try {
    localStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    // Private mode: back on next visit.
  }
}
