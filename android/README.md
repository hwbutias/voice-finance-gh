# Voice Finance for Android

The same Voice Finance app as the website, plus three things a website can't do:

1. **Dials MTN codes by itself.** "Check my airtime" sends `*124#` in the background and shows
   MTN's answer in the app, read aloud. No dialer, no tap.
2. **Fills in MTN's MoMo menu up to your PIN.** "Send 20 cedis to 024 400 1250 for food" opens
   `*170#` and goes through it: Transfer Money → MoMo User → number → number again → amount →
   reference. It stops when MTN asks for the PIN. **You type the PIN yourself**; the app never
   types, reads or keeps it. "What's my MoMo balance" goes My Wallet → Check Balance and stops at
   the PIN the same way.
3. **The phone's own voice and speech recognition.** Android's built-in browser view has neither.

While it goes through MTN's menu, a small **live card sits at the top of the screen, over MTN's
screens**: "Going through MTN's menu…", then a tick for each step as it types ("Chose: Transfer
Money", "Typed the number 0244001250", "Typed the amount 2", "Typed the reference Food"). At the
PIN screen it shows and reads out MTN's own summary without the PIN question, for example "MTN
shows: Transfer GHS 2.00 to ZELIA AWINI. Fee GHS 0.00. If that's right, enter your PIN. If not,
press Cancel. I never see or type your PIN." After the PIN it shows and reads MTN's answer, then
the card closes by itself (or tap Close). The card never takes the keyboard, so the PIN goes
straight into MTN's box. Spoken steps are in English (the phone has no Twi voice); the card's
words are in the app's language. With "Hide balances" on, MTN's answer is shown but not read out.

Before anything is dialled, the app asks: "Please confirm: send GH₵2.00 to 024 400 1250, reference
“Food”, with your MTN MoMo. Say yes or no." Nothing happens until you say or tap yes.

If a phone can't ask `*124#` in the background, the app opens it on screen instead and reads MTN's
answer off the screen (with menu filling on).

`*138#` (data bundles) and `*567#` (Mashup) open by themselves; you choose in MTN's menu.

## Install (pilot)

**Updating from 0.1.0:** version 0.2.0 was built on a different computer, so it is signed with a
different development key. Uninstall the old Voice Finance app first, then install the new one
(Android refuses to update an app signed with another key).

1. On the Android phone, open the site and sign in, then download
   `https://voice-finance-test.onrender.com/download/voice-finance.apk` (the app offers the link
   on MTN cards when you use the site on Android).
2. Open the downloaded file. Android asks to allow installs from your browser: allow it once.
3. Open **Voice Finance**. The first time, allow **Phone calls** (to dial MTN) and **Microphone**.
4. To have it fill in MTN's menu: **Settings → Accessibility → Installed apps (or Downloaded
   apps) → Voice Finance: fill in MTN menus → On**. The app's MTN card has a button that opens
   this page. On Android 13 and later, if the switch is greyed out: Settings → Apps → Voice
   Finance → ⋮ → **Allow restricted settings**, then try again.

Without step 4 the app still dials `*170#` itself; you go through MTN's menu yourself.

## How it stays safe

- It acts on MTN's screens **only right after you ask**, for at most two minutes, and only on the
  phone's own USSD window (not on other apps).
- It chooses menu options **by their words** ("Transfer Money", "MoMo User"), never by guessed
  numbers. If MTN's menu says something it doesn't recognise, shows the same screen twice, or takes
  too many steps, it stops and says "Please carry on yourself".
- It stops at any screen asking for the PIN (also "MM #", "secret", "passcode", "password", a
  "fee is … total amount" summary, or any box that hides what is typed). It never reads what is
  typed into a box.
- Only the app's own site gets the phone features; other links open outside the app.

The menu words come from MTN's menu as it is known today. Before relying on it, try it once on a
real MTN line and send a small amount. If MTN changes the wording, the app stops (it never guesses)
and the words in `app/src/native/bridge.ts` (`MTN_MENUS`) need updating.

## Why not the Play Store (yet)

Google restricts apps that use an accessibility service for anything other than helping people
with disabilities, so menu filling can be refused in review. For the pilot the app is installed
from the download link. A Play Store version would drop menu filling (dialing and `*124#` answers
stay).

## Dual-SIM phones

If the phone has two SIMs and none is saved, the app asks once "Which SIM is your MTN MoMo
line?" and dials `*170#` on that SIM from then on (`TelecomManager.placeCall`). If the saved SIM
is removed or swapped, it asks again. This needs the "Phone" permission (`READ_PHONE_STATE`); if
it is refused, the phone's default SIM dials.

## Checking it on a phone (debug builds)

`adb logcat -s VF-USSD` shows what the engine does (release builds log nothing):

1. `UssdLauncher: placing *170# via ACTION_CALL uri=tel:*170%23 sim=default` (or
   `via TelecomManager.placeCall … sim=MTN` on a dual-SIM phone)
2. `UssdService: event type=32 pkg=… phonePackage=true` (the package that shows USSD on this
   phone; `phonePackage=false` means the app doesn't know that package yet and won't fill the menu)
3. `UssdService: screen pkg=… box=true password=false action=REPLY step=menu`, and at the PIN
   `action=PIN`

Never logged: what is typed in a box, or the PIN screen's text.

### Batch 1 flows (declared flows, `flow/`)

A send from the app now runs a declared flow (`MtnFlowRegistry`). Logcat shows
`Flow: txn=vf-… step=… question=… options: [1|Transfer Money] [2|…]` for each screen, then
`Flow: decision=Reply(…)`, `PinHandoff`, `Failed(error=…)`, `PendingCheckApprovals(…)` or `Lost(reason=…)`.

To run any of the four Batch 1 flows from a computer, with the app open on the phone (debug
builds only; protected so only `adb` can send it):

```
adb shell am broadcast -a gh.voicefinance.app.RUN_FLOW -n gh.voicefinance.app/.DebugFlowReceiver \
  --es flow '{"flow":"SEND_MOMO_ON_NET","phone":"0244001250","amountPesewas":"100","reference":"Test"}'
# other flows:
#  {"flow":"SEND_OTHER_NETWORK","phone":"020…","network":"TELECEL","amountPesewas":"100","reference":"Test"}   (or AT, GHANAPAY)
#  {"flow":"SEND_BANK_ACCOUNT","bankName":"GCB","accountNumber":"…","amountPesewas":"100","reference":"Test"}
#  {"flow":"PAY_MOMOPAY","merchantId":"…","amountPesewas":"100","reference":"Test"}
adb logcat -s VF-USSD
```

### Sign-in code from the SMS (Google's consent screen)

On the sign-in code step the page asks for the code the standard way (WebOTP,
`navigator.credentials.get({otp})`). The WebView can't, so on our site `MainActivity` adds a small
shim that hands the request to `sms/SmsConsent.kt` (Google Play services' SMS User Consent API).
When the SMS arrives, Android asks "Allow Voice Finance to read this message?". Only on Allow is that
one message handed over, and `sms/SmsCode.kt` takes the code only if the last line is
`@<our site> #123456` (the server writes it). A bank or MoMo code never matches. No SMS permission;
nothing read in the background; the message and code are never logged or kept. Phones without
Google Play services (some Huawei) just type the code.

### Test log (no computer needed)

Debug builds keep the same `VF-USSD` lines on the phone (`TestLog`, at most 1,000 lines). Long-press
the app icon, then **Test log**: it shows the lines with **Share**, **Copy** and **Clear**. Share sends
a short header (app version, phone make and model, Android version, whether "Fill in MTN menus" is on)
and the lines as plain text. Digit runs of 6 or more (phone, account and merchant numbers) are cut
to their last 3 digits before they are stored. Like Logcat, it never holds a PIN, anything typed into
a PIN box, or the PIN screen's text, and release builds keep nothing.

To test a flow: send 1 cedi from the app, press Cancel when MTN asks for the PIN, open Test log, Share.

Every flow stops at the PIN. Nothing is sent unless you type the PIN. Press Cancel on MTN's
screen to end the test without sending.

What each outcome means:

- **Menus**: options are picked by their words, never by number. "More", "Next", "#" and
  "99" pages are followed, up to 5 pages, then it stops.
- **Never chosen or answered**: Change/Reset PIN, Upgrade Profile and Link Bank options;
  one-time codes, passwords and security codes; a final "1. Confirm 2. Cancel" screen (you
  choose).
- **MTN said no** (limit, funds, wrong merchant, account or number, unregistered wallet,
  connection or MMI error, timeout, busy, cancelled): reported with a code and never retried.
- **The session breaks after the amount, or MTN's answer is unclear**: "check My Approvals".
  The same payment (same recipient and amount) is then refused for 15 minutes, so nothing is
  redialled by itself.
- **The PIN screen**: the recipient name, amount, fee, tax and total are read from MTN's
  printed text. A value MTN didn't print is left out, never taken from a fee table.

The menu paths and error wordings come from the project's description of MTN's menu, not from
screens published by MTN. The Logcat lines from a real phone are what confirm or correct them.

## Signing

Every build is signed with one pilot key, so a new version installs over the old one. The key is
never in git. Only its public fingerprint is committed, in `android/pilot-cert.sha256`.

A build reads the key from the environment:

- `VF_SIGNING_KEYSTORE_B64`: the keystore, as base64 on one line. `VF_SIGNING_KEYSTORE_FILE`
  (a path) also works.
- `VF_SIGNING_PASSWORD`: the keystore password, which is also the password of the key `pilot`.

`npm run android:build` checks the APK's certificate against the fingerprint. If it doesn't
match, the build stops and nothing is copied to the download link. A build without the key still
works for local tests (`./gradlew assembleDebug`), but it is never published.

If the key is ever lost, make a new one, update `pilot-cert.sha256`, and expect every phone to
uninstall the app once.

## Contacts

"Send Ama 20 cedis": the app asks once for **Contacts**, then searches the phone's contacts for
"Ama" on the phone (`PhoneContacts.kt`, bridge `findContacts`). Only the matches go back to the
assistant (at most 10, Ghana mobile numbers): one match goes to the confirmation, several give
"Which one?". The contact list never leaves the phone and is never stored or logged. If Contacts
is refused, the assistant asks for the number instead.

## Build

Needs Java 17+ and the Android SDK (platform 35, build-tools 35):

```
export ANDROID_HOME=/path/to/android-sdk
npm run android:build      # tests, builds, copies to app/public/download/voice-finance.apk
```

`-PappUrl=https://…` (in `android/`, `./gradlew assembleDebug -PappUrl=…`) points it at another
site. The pilot build is signed with a development key: when a later build comes from another
computer, uninstall the old app first. A release key (kept secret, outside the repository) is
needed before wider sharing.

## Files

- `MainActivity.java`: the app window, the `window.VFNative` bridge, speech, permissions.
- `UssdLauncher.kt`: dials `tel:*170%23` directly (ACTION_CALL, or the saved MTN SIM).
- `UssdLog.kt`: the `VF-USSD` debug log.
- `UssdDriver.java`: decides each reply from MTN's screen (tested in `UssdDriverTest.java`).
- `UssdService.java`: the accessibility service that types the replies and stops at the PIN.
- `UssdSession.java`: the one armed request, two minutes at most.
- `flow/`: `UssdMenuParser` (options and pages), `MtnFlowIntent` (what is asked, with its
  clientTxnId), `MtnFlowRegistry` (the steps of each flow and the blocked list), `MtnFlowRunner`,
  `MtnErrorClassifier` (with `ConfirmationSummary`), and `PendingApprovalsLock`.
- `voice/`: `TwiNormalizer` (Twi and mixed sentences turned into canonical English and a
  `TransferIntent`), `VoicePrompts` (the prompt key map and digit-by-digit reading),
  `VoicePromptPlayer` (recordings, the server's Twi voice, or the phone's voice; and
  `KhayaSpeechClient`, which uses our server, see `docs/ANDROID-VOICE-PROXY.md`), `VoiceLanguage`.
- `src/debug/`: `DebugFlowReceiver`, the adb trigger above.
- Web side: `app/src/native/bridge.ts` (Web Speech on top of the phone, USSD plans).

## Guided menu steps (0.3.7)

When the menu shows a screen the app's plan doesn't cover (airtime, data, loans, any option, on
any network the page opens with `runUssd`), the app no longer stops. It reads the options aloud
(or the question), listens once, and types the option the person names: by number ("two",
"baako") or by its words ("airtime", "pay loan"). A question with no menu (number, amount) takes
the digits they say. Unclear answers are asked again, up to three tries; after that the card
says to tap the choice on the screen, and tapping it yourself always works too. Never on a PIN
screen: the PIN stop comes first and the microphone stays off until the PIN is done. Declared
money flows (MtnFlowRegistry) keep stopping for the person instead. Plan field `guided` (default
true); words `choose`, `again`, `tapIt`, `answer`. Status `choose` tells the page a step is
waiting. Not yet tried on a real phone.

Tap feedback: `VFNative.tap()` now uses the vibrator and the system click directly, so it works
when the phone's "touch sounds" / "touch vibration" settings are off. The click follows silent
mode. `VFNative.speak` answers `error: "no_voice"` when the phone has no voice for the language
(Twi, usually) and `status()` includes `tts` (whether the phone's voice engine is ready).

## Talk without opening the app (0.3.8)

- **Hold the power button** (or swipe up from a bottom corner, depending on the phone): Voice Finance pops up at the bottom of the screen over any app, already listening. To set this up once, go to Profile, then "Talk to me without opening the app", which opens Android's setting, and choose Voice Finance as the "Digital assistant app". On Samsung phones, also set Settings → Advanced features → Side button → Press and hold → Digital assistant.
- **Quick settings tile:** pull down the quick settings, tap the pencil to edit, and add "Voice Finance".
- **Shortcut:** long-press the app icon and choose "Talk", or drag "Talk" to the home screen.

The pop-up is `AssistActivity`: the same screen as the app, see-through, showing the site's `/assist.html`. Questions are answered there by the AI. Money, balances, data and other menu requests open the full app with the words (`?ask=`), where they are checked and confirmed as usual. The pop-up never runs a USSD menu, never shows over the lock screen, and stops listening as soon as it closes.

## PIN privacy and copies of the app (0.3.9)

- **Changed copies refuse to run.** At start the app checks that it is signed with the official key (`pilot-cert.sha256`, built into `BuildConfig.OFFICIAL_SIGNER`). A copy someone took apart and re-signed, for example to record PINs, shows a red warning instead of opening.
- **Our screens are private.** `FLAG_SECURE` means no screenshots, recordings or casting of our screens. On Android 12 and later, other apps' pop-ups are hidden over them.
- **Before a menu that ends at a PIN** (`ScreenGuard.beforePin`), the app checks for apps that can read the screen and for screen recording or sharing:
  - apps that can read the screen are accessibility services that aren't ours or built into the phone;
  - screen recording or sharing is detected on Android 15 and later.
  If it finds either, it says so plainly and offers three buttons: Stop, Open Settings, or Continue anyway. The names of those apps stay on the phone.
- The network's own PIN box belongs to the phone, so no app can lock it. Voice Finance never reads it.
- People can check that they have the real app on the website's `/real-app.html` page.

## Scan a bill (0.4.0)

- **"Scan a bill"** in the assistant opens the camera, or lets you pick a photo already on the phone. Google's free on-device text recognition reads the bill on the phone (Play services; no paid service, no upload).
- **Only the words go back to the page.** The photo is deleted from the app's cache straight away. `PhotoProvider` isn't exported and serves only that one file.
- **What's read from the bill:** `app/src/bills/photo/read-bill.ts` takes only what's clearly labelled on it: the biller, the meter or account number, and the amount due. When there's no "amount due" label and the bill shows several amounts, it doesn't guess.
- **Every bill is now checked first,** typed, spoken or scanned: a "Please confirm" card with Cancel or Pay comes before the network's Pay Bill menu opens. The PIN is still typed by the person on the network's own screen.

## Faster menus: say it up front, talk over the prompt (0.4.1)

- **Say it up front.** The page can send the person's own words in the plan, for example `say: ["data bundles", "1GB"]`. On a menu the plan doesn't cover, the first phrase that clearly matches exactly one option is typed straight away, with nothing read out. Only the option's words count: never a bare number or "next", which meant nothing before the menu was seen. Anything unclear falls back to asking. The PIN stop still comes first, and the PIN screen's summary is read aloud.
- **Short prompts.** A guided step says only "Say your choice. Or say: read them." (`words.chooseShort`). The options are on the card. Then it listens at once, before the network's menu times out. "Read them" or "what are the options" reads them aloud.
