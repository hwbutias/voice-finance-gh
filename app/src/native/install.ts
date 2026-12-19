/** Imported first by main.tsx: inside the Android app, the phone's speech is set up before the app starts. */
import { installNative } from "./bridge";

if (typeof window !== "undefined") installNative();
