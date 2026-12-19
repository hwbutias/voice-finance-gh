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
- Web side: `app/src/native/bridge.ts` (Web Speech on top of the phone, USSD plans).
