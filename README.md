# Voice Finance (working name)

A multilingual (English and Twi) voice financial assistant for Ghana.
Product name and branding are still to be decided (PRD §45).

> **Core principle:** Voice replaces navigation, not authentication.
> The assistant prepares transactions; the financial provider always handles
> PIN / OTP / biometric approval. This code never requests, stores or transmits
> financial credentials.

## Status

Simulation-first core logic. No real money moves. The first real provider connection is
the **MTN MoMo sandbox** (test money only): set `MOMO_COLLECTION_KEY` and
`MOMO_DISBURSEMENT_KEY` and it appears under *Add an account*. See
[docs/MTN-MOMO.md](docs/MTN-MOMO.md). Twi speech (decision 3) uses **Khaya AI** when `KHAYA_API_KEY` is
set on the server, both for listening and for spoken Twi replies (each request uses Khaya
credits; the key never reaches the phone); without it, the microphone and spoken replies are
English only. Spoken replies use **Abena AI**'s natural Ghanaian voices (Akua for English, Abena
for Twi) when `ABENA_API_KEY` is set (prepaid Abena credits; each spoken sentence is sent to Abena;
Khaya stays the Twi backup); without it English is read by the phone's own voice. Data retention (decision 12) follows [docs/RETENTION.md](docs/RETENTION.md): the
server deletes expired sign-in codes, old sessions, notices and assistant figures once a day
(`VF_RETENTION=off` turns it off); money records are kept for 5 years. A customer signed in with
their number can close their account in Profile. Live (real-money) integrations are enabled only after
provider approval, security review and regulatory requirements are met.

## Getting started

Requires Node.js 20 or newer.

```bash
npm install
npm test          # run the test suite
npm run typecheck # check types without building
npm run build     # compile to dist/
npm run dev       # run the prototype app at http://localhost:5173
npm run e2e       # browser tests of the main flows (first time: npx playwright install chromium)
```

Prototype tips: add `?theme=dark` or `?lang=tw` to the URL to open it in dark
mode or Twi, `?screen=voice&state=prepared` to open the assistant at a state, and
`?mode=agent` for Agent mode (prototype controls above the phone answer for
pending transactions and change what networks report), `?screen=automation` to open Smart automation (use "Money arrives" above the phone to
simulate incoming money; sweeps are applied to demo balances directly).
Profile → "Easier to use" has text size and simplified mode (also `?text=large|larger`
and `?simple=1` for screenshots). `?offline=1` starts the app as if offline (or use the
browser's offline switch), and `?screen=drafts` opens "Payments to send later". `?lowdata=1` turns on "Save data".

Pricing (decision 11): the app is free during the pilot. It counts which areas people open
(counts only, kept 12 months; staff see totals in Admin → Language and AI) to inform price
interviews after the pilot. See docs/DECISIONS-NEEDED.md #11.

Production hosting (decision 8) is a managed server in an Accra data centre, because the Bank of
Ghana's 2026 cyber directive keeps customer databases in Ghana. Setup, HTTPS, encrypted nightly
backups and restore drills: [docs/DEPLOY-GHANA.md](docs/DEPLOY-GHANA.md).

## Site

**Real only** (decided 18 Dec 2026). The one public site will be the real one at
`https://<your domain>` on the Accra server: real accounts, real money through Hubtel, sign-in
by SMS for invited numbers only, and no demo anywhere. It is **not live yet**: it goes live once
Hubtel's keys, the Accra server and your domain are in place
([docs/LAUNCH-READINESS.md](docs/LAUNCH-READINESS.md)).

**Before launch** (18 Dec 2026): https://voice-finance-test.onrender.com runs the real app,
not the demo: an empty start with no sample people, balances or labels, behind the site
password. You sign up with your own number. Until Hubtel is connected, payments go through
MTN's own test system (test money, named "test money until launch" in the app) and the sign-in
code is shown on screen until text messages are connected: sign-in codes go by real SMS through
Arkesel as soon as ARKESEL_API_KEY and ARKESEL_SENDER are set on the site (chosen 18 Dec 2026). That is the `VF_PRELAUNCH=1`
setting (below); it comes off the day Hubtel's keys arrive. Render's free plan keeps no disk, so
accounts there are wiped when the service restarts or redeploys. The demo code stays in the
repository for the automated tests and local development only, and is never deployed.

`VF_PRELAUNCH=1` with real mode: SITE_PASSWORD required; the invite list, SMS and backups
optional; MTN test keys (MOMO_COLLECTION_KEY, MOMO_DISBURSEMENT_KEY) used when Hubtel isn't set.

Real mode (`npm run build:live`, then `VF_MODE=live npm start`): real providers and real money
only, no demo data, SMS sign-in for invited numbers, and its own build of the app with no demo
controls or labels. Payments and sign-in texts go through Hubtel ([docs/HUBTEL.md](docs/HUBTEL.md)); going live step by step: [docs/GO-LIVE.md](docs/GO-LIVE.md); check the Hubtel keys without moving money: `npm run hubtel:check`; what's ready and what's still needed from you and Hubtel: [docs/LAUNCH-READINESS.md](docs/LAUNCH-READINESS.md); server files: [deploy/](deploy/README.md). Smart rules and business sweeps are off in real mode (Hubtel shares no balances and asks for approval on every payment), and balances the network doesn't share say "Balance not shared". It won't start until every real service is connected; see
[docs/REAL-MODE.md](docs/REAL-MODE.md).

Test-only server mode (local development and automated tests; never deployed publicly):
`npm run build:site` builds the server and the app (which then starts on the server, not the
in-browser demo), and `npm start` runs both on one port (`src/server/site.ts`). It refuses to
start without `SITE_PASSWORD` (12+ characters): every page and API call sits behind that
shared password, then the usual phone sign-in (the code is shown on screen, labelled demo,
because no SMS provider is chosen). Other settings: `PORT`, `VF_DB` (database file),
`VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY` (keep push working across restarts), `PUBLIC_URL`.
It is a prototype host, not production: simulated providers unless MTN sandbox keys are set
(set all six `MOMO_*` values from `.env.momo` on a host without lasting files, so a restart
doesn't make new sandbox API users).

Twi review: `npm run twi:export` writes `docs/twi-review/twi-review.csv` for a native speaker;
`npm run twi:check -- returned.csv --write` brings their corrections back. A second sheet,
`twi-listening.csv` (`npm run twi:listening-export` / `twi:listening-check`), covers the Twi
words and test sentences the assistant listens for (see `docs/twi-review/README.md`).
The Twi text is an unreviewed draft and needs native-speaker review.

Admin portal (staff, ADMIN-001): with `npm run dev:full` running, open
http://localhost:5173/admin.html and pick a demo staff role (fictional people; the
sign-in code is shown on screen because no email/SMS service is chosen). A fraud
analyst can review and decide flagged scam reports, automatic pauses and high-risk
payments; an auditor can read everything and the audit log but decide nothing;
operations, finance and support see payments, reconciliation, customer lookup
(by phone number or customer ID), agents and automation, each only as their role
needs; all read-only and masked. Staff can't move money, see credentials or
act as a customer. Support officers work the cases customers report (notes,
status, resolution; resolving records what the provider did and never moves
money); technical staff see language and AI results (counts only, never the
words), system health and feature switches (live connections stay locked);
operations write service notices that a second person publishes to customers'
notifications; compliance keeps the regulatory register and period reports; the
super admin adds staff, changes roles and disables access. It works with the dev API only (not the in-browser demo).

## Project layout

```
docs/    product and design notes
app/     React + Tailwind prototype (uses the core in src/)
src/     core library: money, phone, lifecycle, intents, providers, disputes, automation
tests/   automated tests (Vitest)
```

## Build plan (step by step)

Steps 1–9 below were the first build plan and are done (apart from Twi speech).
From here the work follows the PRD's own release roadmap, tracked in
[docs/PRD-PROGRESS.md](docs/PRD-PROGRESS.md).
What is left waits on business decisions, listed with options in
[docs/DECISIONS-NEEDED.md](docs/DECISIONS-NEEDED.md).

1. [x] Project foundation — TypeScript, Vitest, README
2. [x] Money (pesewas) and Ghanaian phone number utilities
3. [x] Transaction lifecycle state machine
4. [x] Structured AI intent schema and validator
5. [x] Mock provider adapter
6. [x] Automation rules engine (e.g. keep GH₵1,000, sweep the rest)
7. [x] Database and internal API (7a–7e all done)
   - [x] 7a: structure, users/accounts, transactions with history, callbacks (`src/db/`)
   - [x] 7b: automation rules, executions and agent records
   - [x] 7c: internal API for payments (`src/server/`): prepare, change, confirm, authorise, submit, cancel, status
   - [x] 7c: automation endpoints (rules, preview, activate with mandate, pause/resume/delete, pause-all)
   - [x] Automation that asks each time for providers without standing approvals (MTN MoMo): the rule prepares the transfer, the user confirms and approves MTN's prompt
     and agent endpoints (dashboard, cash-in/out, alerts, reconcile)
   - [x] 7d: prototype reads and writes through the API
   - [x] 7e: automatic transfers are sent: each planned sweep becomes a payment
     authorised by the rule's mandate (`src/server/sweeps.ts`), never sent twice,
     re-checked at sending time (rule still on, mandate valid), resumed after an outage
     - [x] Voice payments (choose "Dev API server" above the phone, or open `?data=api`)
     - [x] Automation screen (rules, previews, balances and history from the server)
     - [x] Agent dashboard (float, cash, cash-in/out, alerts, reconciliation). The server
       never sends full customer numbers to the browser, so they always show masked.

   Run the development API with `npm run api` (port 8787; prints a demo sign-in
   token; not for production). `npm run dev:full` starts the API and the prototype
   together; the prototype's dev server adds the sign-in token itself, so the token
   never reaches the browser. Development uses Node's built-in SQLite (no install). The production database
   is not decided; database code stays behind repositories so it can be swapped.
8. [x] Prototype screens, one at a time
   - [x] Home
   - [x] Voice assistant (scripted phrases; real microphone and AI come later)
   - [x] Confirmation and dispute cards (dispute dossier, status checks)
   - [x] Smart automation
   - [x] Agent dashboard
9. [x] Text assistant, then voice (Twi speech still open: needs a speech service)
   - [x] 9a: `POST /assistant/interpret` turns typed words into a **draft** (`src/server/assistant.ts`).
     The AI service only proposes; our rules (`validateIntent`) decide missing details and
     confirmation, and the user still taps through the normal screens. It cannot confirm,
     approve or switch anything on. The service is swappable (`Interpreter`); Claude is the
     first one (`src/server/claude-interpreter.ts`: structured output, refusal fallbacks on).
     Limited to 20 requests per user per minute.
   - [x] Free demo understanding (`src/server/demo-interpreter.ts`): simple keyword rules,
     **no AI, no network, no cost**, for a few patterns ("Send Ama 20 cedis", "Send 50 to
     024…", "What's my balance?"). The dev server uses it by default. Claude is used **only**
     if you set `ANTHROPIC_API_KEY` (that uses your API credits); `VF_ASSISTANT=off` turns
     typing off. The typing box says which one is answering.
   - [x] 9b: a typing box on the Voice screen ("Send Ama 20 cedis"). The server's draft is
     checked again in the app, names are matched to contacts on the phone (never sent to
     the AI), and the usual confirmation card fills in; the user still confirms and
     approves on the provider. Missing details are asked for, not guessed. Only money
     transfers and balance questions work by typing for now.
   - [x] Balance questions by typing ("What's my balance?", "How much is in my GCB?"):
     read-only, nothing to confirm. Lists each account and a total; an account whose
     provider can't be reached is shown as such and left out of the total.
   - [x] "Type a request instead" on the Home screen opens the assistant with the typing box
     ready (the microphone button still opens it for speaking).
   - [x] Real microphone, English only for now (`app/src/voice/speech.ts`): the browser's
     built-in speech recognition (free; in Chrome the audio goes to Google to become text),
     behind a swappable `SpeechInput`. Asks for consent first and can be turned off; no
     recordings are received or kept; the microphone stops when you confirm (before
     approval); unsure recognition asks you to repeat. Anything that looks like a PIN,
     password or code (spoken or typed) is not sent to the assistant. Needs "Dev API
     server"; in the in-browser demo the orb still plays the scripted phrases.
   - [x] Spoken replies (`app/src/voice/voice-out.ts`): the browser's built-in voices (free),
     behind a swappable `SpeechOutput`; amounts said as "20 cedis", "50 pesewas". Speaker
     button to mute (remembered on the device). Discreet: with "Hide balances" on, balances
     are never read aloud. Twi replies use Khaya's voice when the server has it (all ask
     screens: assistant, Insights, Business, Agent); otherwise they're shown, not spoken. Stops before
     the microphone listens.
   - [x] Asks which account to pay from when none was named ("Which account should I send
     GH₵100.00 from?"), with each account's balance (masked when balances are hidden);
     "from my MTN" skips the question. Never picks an account silently.
   - [x] Change the amount while the card shows: type or say "make it 150 cedis" (the
     "Change amount" button opens the box). The amount is read on the device; the fee is
     re-quoted and the user must confirm again. Unclear text, the same amount, or a PIN
     leave the card as it was. Cancel while listening only stops listening.
   - [x] Accounts (PRD ACC-001; "Manage" next to Connected accounts on Home, or
     `?screen=accounts`): add a Mobile Money or bank account (the provider asks you to
     approve on its own prompt; this app never asks for a PIN; demo: Ecobank, number
     1441 0001 2345, with "Approve on provider prompt" above the phone), your own names,
     a default account the assistant pays from instead of asking (it shows on the card),
     reconnect after the provider's permission ends ("Expire now" above the phone), and
     disconnect (kept in history; rules that use the account are paused). Server:
     `src/server/accounts.ts`.
   - [x] Activity tab (`?screen=activity`): payment history with filters and details
     (timeline, provider reference, masked numbers), "Check status with provider", and
     status recovery: opening the app asks providers about payments still in progress
     (`POST /transactions/check-in-flight`; it never re-sends). Real history needs
     "Dev API server"; the in-browser demo shows sample activity.
   - [x] Profile tab (`?screen=profile`): language, theme, hide balances, accounts and
     default, microphone consent, spoken replies, contacts, privacy, agent mode, sign out,
     delete my data on this device.
   - [x] App sign-in (prototype): with "Dev API server", onboarding signs in on the server
     (phone + code shown on screen, `src/server/auth.ts`) and keeps a session; Profile lists
     devices. Demo number 024 412 3456 opens the demo data; other numbers start empty.
   - [x] Bills, airtime and data (`?screen=bills`, or Home → Pay Bills): choose a demo
     biller, check the meter/customer/phone number with the biller, pick an amount or
     bundle and an account, confirm, approve on the provider's prompt, get a receipt (and
     a DEMO token for prepaid electricity). Billers can be saved. `src/billers.ts`,
     `src/server/bills.ts`.
   - [x] Several requests in one message (PRD §10.4): with "Dev API server", type
     "Send 100 cedis to 055 880 0487, buy me 20 cedis airtime and pay my internet bill".
     The assistant lists the plan and does one at a time; airtime, data and bills continue
     on the Bills screen, filled in. The free demo rules understand this (no AI, no cost).
   - [x] Saved, favourite and recent recipients (Profile → Saved and recent recipients, or
     `?screen=recipients`): nicknames ("Send 50 cedis to my landlord"), favourites, "the
     person I paid yesterday", save after paying, name-mismatch warning on the card (demo:
     "Send 20 cedis to Yaw"). Kept on this device only.
   - [x] Bank accounts as recipients (REC-07): with "Dev API server", type "Send 200 cedis
     to GCB account 1021300040506" (demo accounts: Ecobank 1441000123456, CalBank
     1400002345678, Stanbic 9040001234567). The bank names the account holder before you
     confirm; only the last 4 digits are shown. `src/banks.ts`, `POST /recipients/verify-bank`.
   - [x] Receipts: after any successful payment tap "View receipt" (success card, Bills, or a
     payment in Activity), then Share or Download. Issued once by the server, numbered,
     never changed; masked numbers only. `src/receipts.ts`, `GET /transactions/:id/receipt`.
   - [x] Cash with an agent (CASH-001): Home → Withdraw (or `?screen=cash`, or type
     "Withdraw 100 cedis"). Pick an agent near you (demo codes 482913, 517204, 330918,
     274650; 902117 is suspended), see the fee, approve on the provider's prompt; the screen
     says to take the cash only after the provider confirms. Deposits: the agent sends it
     ("Agent sends it" demo button). Report a problem gives a case number. `src/cash.ts`.
   - [x] Draft an automation rule by typing or speaking ("Keep only 1000 cedis in my MTN and
     move the rest to GCB", "When my MoMo goes above 500, send the extra to GCB, up to 2000
     a day"). The assistant only **drafts** it: "Review the rule" opens the rule editor
     filled in, with anything unsaid left empty to fill in. Nothing is saved or switched on
     until you tap Save or Turn on, and turning on still needs the provider's approval
     (mandate). Needs "Dev API server".
   - [x] Notifications: the bell on Home shows unread ones (or `?screen=notifications`).
     Created by the server when a payment finishes or is delayed, money arrives, or a rule
     acts (`src/notifications.ts`, `GET /notifications`, `POST /notifications/:id/read`,
     `POST /notifications/read-all`). "Alerts on this device" uses the browser's own
     notifications, off until you turn it on; amounts are left out while balances are
     hidden. Phone push and SMS need a provider (not chosen).
   - [x] Bill reminders: on Pay bills, tap the bell next to a saved biller and choose the
     due day and how many days before (`src/reminders.ts`, `PUT/DELETE
     /bills/saved/:id/reminder`). The reminder appears in Notifications; tapping it opens
     that biller. It never pays anything by itself.
   - [x] Agent commands (`?mode=agent`): type or say "What's my MTN float?", "How much
     have I earned today?", "Alert me when Telecel float is below 800", "Reconcile today's
     transactions" or "Deposit 500 cedis into 0244123456". Cash commands only fill in the
     cash sheet (network guessed from the number, flagged to check); the agent still taps
     Send to network. Discreet mode masks customer numbers and turns off spoken replies.
   - [x] Business mode, part 1 (`?mode=business`, or choose Business at sign-up, or Profile →
     Switch to business mode): set up the business, record sales and expenses (category, how
     it was paid, date, note), and see today / this week / this month. The total is "money in
     minus money out" from what you recorded, never called profit, with notes on what may be
     missing. Wrong records are cancelled with a reason, never deleted. Recording never moves
     money. `src/business.ts`, `GET/PUT /business/profile`, `GET/POST /business/entries`,
     `POST /business/entries/:id/void`, `GET /business/summary`.
   - [x] Business mode, part 2: the Invoices tab (`?mode=business&tab=invoices`). Make an
     invoice for a customer (new or saved), record payments as they come in (each becomes a
     sale with a receipt), see who owes what and what is overdue, and share a payment request
     or receipt yourself (Share, Copy text, or SMS when the customer's phone is saved). The
     app never messages customers or collects money.
   - [x] Business mode, part 3a: ask about the business by typing or speaking ("How much did
     I sell this week?", "Who owes me?", "Record an expense of 20 cedis for transport"), the
     Report tab (`?mode=business&tab=report`) with a comparison to the period before, a CSV
     download of the records, and "Read the report aloud". Answers come from your own
     records; nothing goes to an AI service.
   - [x] Business mode, part 3b-1: "Business accounts" card. Choose which connected accounts
     are for the business (they're tagged "Business" in Accounts) and see their balances.
     "Sweep sales to the bank" opens an automatic rule, filled in, to move sales above an
     amount you choose from the business wallet to the bank. It's an ordinary rule: nothing
     moves until you turn it on and approve on the provider's prompt.
   - [x] Business mode, part 3b-2: staff. "Staff" in the business header: add someone by
     phone number as a Sales clerk, or remove them. A Sales clerk signs in on their own phone
     and can only record sales and expenses and see what they recorded. To try it, choose
     "Dev API server", restart onboarding, and sign in with the demo helper's number
     020 555 0100, choosing Business. The owner sees "Recorded by …" on their records.
   - [x] Insights, part 1: on Home, "Where your money went". Money in and out, fees,
     spending by category compared with the period before, regular payments, anything unusual
     for you, and what the numbers may be missing. Tap a payment's category to correct it.
   - [x] Cheapest route, part 1: type "Send 300 cedis to 055 880 0487" with no default
     account. "Which account?" lists each account's fee and arrival, cheapest first. With a
     default account (Accounts → Make default), the card offers a cheaper account if there is one.
   - [x] Cheapest route, part 2: type "Pay my electricity bill using whichever account charges
     the lowest fee" (then Open Bills), or "Send 300 cedis to 055 880 0487 from the cheapest
     account". On Bills, "Find the cheapest account" compares the fees.
   - [x] Insights, part 2: ask "How much did I send to my mother last month?" in the box on
     the Insights screen, or to the assistant on Home (then tap "Open Insights"). "Read the
     summary aloud" (English) and "Download statement (CSV)" are under the box.
   - [x] Scam warnings, part 1: type "Send back the 200 cedis Kofi sent to me by mistake to
     055 880 0487 from MTN MoMo", or "Send 1000 cedis to 055 880 0487 from GCB Savings". The
     card says "Stop and check: this could be a scam" with the reasons; Confirm works only
     after ticking the box. "Report a scam" stops the payment. A first payment to someone shows
     a small note. These are simple rules, not proof, and use no AI service.
   - [x] Scam warnings, part 2: Profile → "Safety and scams". Pause sending (then try a
     payment: the assistant says it's paused), report a scam or "someone else may be using my
     account", and read the safety tips. Decline three payments on the provider prompt within
     half an hour and sending pauses itself for 30 minutes. Type "I've been scammed" to go
     straight to the report form. With "Dev API server", signing in on a second phone notifies
     you, and that phone's payments carry a warning for a day.
   - [x] QR scanning, part 1: Home → "Scan a code to pay". Try the demo codes: Esi's
     Provisions (you type the amount), Kofi's Chop Bar (GH₵45.50 for bill INV-2041, filled in
     and locked), a code with a different name on it (warning), an unknown merchant and a
     damaged code (both refused). "Continue to pay" goes through the normal bill steps. The
     camera and photo options need a browser with a QR reader (e.g. Chrome on Android); you
     can also paste a code's text. Only made-up demo merchants; no AI.
   - [x] Bills and invoices, part 2: Scan → "Bill or invoice". Try the demo bills (an ECG SMS,
     a Ghana Water email, a shop invoice, one with the amount missing, and a suspicious "final
     notice" that asks for MoMo to a phone number). Found details are marked "check it",
     missing ones "fill in". A photo of a bill is shown on the phone while you type; if it has
     a QR code, the code is read. Writing in photos isn't read yet (no service chosen).
   - [ ] Twi speech (needs a specialised speech service; not chosen yet) Needs "Dev API server" with the assistant on; the
     in-browser demo shows the box switched off and says why.
