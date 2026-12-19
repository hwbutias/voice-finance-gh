# Speech through our server: the contract the Android app uses

The Android app never holds a Khaya (or Abena) key. Khaya's own terms say keys must not go in
mobile apps. The app calls **our** server, and the server calls Khaya with the key it keeps in
its environment (`KHAYA_API_KEY`, `ABENA_API_KEY`). These endpoints already exist and are the ones
the website uses (`src/server/speech.ts`). The Kotlin client is `KhayaSpeechClient` in
`android/app/src/main/java/gh/voicefinance/app/voice/VoicePromptPlayer.kt`.

Base URL: the app's own site (`BuildConfig.APP_URL`), for example
`https://voice-finance-test.onrender.com`. Sign-in: `Authorization: Bearer <session token>`, the
same session the page has.

## GET /api/speech/status

No sign-in. Answer: `{ "twi": boolean, "twiVoice": boolean, "englishVoice": boolean }`.
It says which speech features this server has switched on.

## POST /api/speech/transcribe?language=twi|eng

Signed in. The body is raw audio (`audio/wav` is best, 16 kHz mono; MP3, FLAC, OGG and M4A also
work), up to 25 MB.

| Status | Meaning |
|---|---|
| 200 | `{ "text": "..." }` |
| 415 | `unsupported_audio` |
| 422 | `no_speech` |
| 429 | `too_many_requests` (10 a minute per person) |
| 503 | `speech_not_configured` or `speech_unavailable` |

The server calls `POST https://api.khaya.ai/asr/v1/transcribe?language=twi`. Audio and text are
never stored or logged.

**Never called while MTN is asking for the PIN**: `KhayaSpeechClient.transcribe` returns null when
`UssdSession.pausedAtPin()` is true. The app also stops the phone's own recogniser and refuses the
page's microphone at that point (`MainActivity.micOffForPin`, `onPermissionRequest`).

## POST /api/speech/say

Signed in. Sign-in is optional for onboarding, which shares one small allowance.

Request: `{ "text": string (1–400 chars), "language": "twi" | "eng" }`.

| Status | Meaning |
|---|---|
| 200 | `{ "audio": base64, "type": "audio/mpeg" \| "audio/wav" }` |
| 400 | `invalid_text` or `invalid_language` |
| 429 | `too_many_requests` (20 a minute per person) |
| 503 | `voice_not_configured` or `voice_unavailable` |

The server calls `POST https://api.khaya.ai/tts/v1/synthesize` (or Abena when it is configured).
Sentences said recently are cached, so a repeat costs nothing.

## Translation: not built

There is no `/api/speech/translate`, and Khaya's translate API has not been read or used. The
app has nothing it needs to translate:

- Recipient names are read exactly as MTN prints them, never translated.
- References are typed as the person said them (letters and digits only).
- All prompts already exist in both languages (`PromptText`).

If translation is wanted later, it needs Khaya's translate documentation first, then a
`POST /api/speech/translate` endpoint built the same way (key on the server, per-person limit).

## What goes into MTN's screens

Only canonical, structured values ever reach MTN's screens: digits for numbers and amounts,
"Payment" or the person's plain reference, and menu choices picked by label. These come from
`TransferIntent` and the flow plan (`flow/MtnFlowPlan`). Raw Twi speech is never typed into a
USSD box.
