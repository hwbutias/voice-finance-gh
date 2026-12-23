# Real mode

Real mode runs the app with real providers and real money. It has no demo data, no stand-ins
and no test routes. Sign-in codes go by SMS only, and only to invited phone numbers.

```sh
npm run build:live      # the server, and the app built for real mode (app/dist-live)
VF_MODE=live npm start
```

The real-mode app is a separate build: it has no demo controls, no "Demo" labels, no sample
phrases and no buttons for features that aren't live. It shows a green **Live** badge.

## It won't start until everything real is there

On start it checks, and lists anything missing:

| Needed | Why | Setting |
|---|---|---|
| Invite list | Only these numbers can sign in during the first trial | `VF_INVITED_PHONES` (Ghana numbers, comma-separated) |
| An SMS service | Sign-in codes are sent by SMS, never shown on screen | Hubtel SMS: `HUBTEL_SMS_*` ([HUBTEL.md](HUBTEL.md)) |
| A real payment provider | Real accounts and payments | Hubtel: `HUBTEL_*` and `HUBTEL_FEE` ([HUBTEL.md](HUBTEL.md)) |
| Backups | Real money records must never be lost | `VF_BACKUP_DIR`, `VF_BACKUP_KEY` ([DEPLOY-GHANA.md](DEPLOY-GHANA.md)) |
| The site's https address | Providers send payment results there | `PUBLIC_URL` |
| The real-mode app | The test-site app has demo controls | `npm run build:live` (or `VF_DIST`) |
| A clean database | The demo database must never be used for real money | `VF_DB` (default `data/live.db`) |

Keys and passwords go into the server's secret settings, never into the code or a chat.

Optional: `SITE_PASSWORD` (12+ characters) keeps the whole site behind a shared password as
well. `KHAYA_API_KEY` turns on Twi speech.
Before launch (`VF_PRELAUNCH=1`) no payment partner is needed: people send through their own MTN MoMo menu, which the chat opens at `*170#` with the details. MTN's test money only runs with `VF_MTN_SANDBOX=1`, for local checks.
`ABENA_API_KEY` reads replies aloud with Abena AI's Ghanaian English (Akua) and Twi (Abena)
voices; without it English uses the phone's own voice. `ANTHROPIC_API_KEY` uses Claude for the assistant
(paid); without it the assistant uses the free keyword rules (decision 5).

### The free assistant

Without a paid AI, the chat still holds a conversation:

- **Everyday chat is answered on the phone** (`app/src/voice/smalltalk.ts`), instantly and even while the
  server is waking up: hello and good morning (also maakye, maaha, maadwo), how are you / how far,
  thanks / medaase, who are you, bye, "what can you do", ok, and "you don't understand". Only a message
  that is nothing but chat matches; "Hi, send Ama 20" goes to the assistant as a request.
- **It remembers a half-finished send.** "Send money" gets "How much, and to whom?", and the very next
  short answer ("Ama 20", "20", "to Kofi", a number) completes it. A different, clear request is taken as it is.
- **More ways of asking:** give, dash and momo someone; "can you send…", "I want to transfer…".
- After a help answer, a "didn't understand" or chat, the starter suggestions show again to tap.

On its own it is keyword rules, not an AI: long or unusual sentences can miss.

### Free AI: Groq (GROQ_API_KEY)

Set `GROQ_API_KEY` (a free key from console.groq.com, no card) and the assistant uses Groq's free
plan (`openai/gpt-oss-120b`; `GROQ_MODEL` changes it) to understand free-form sentences in English,
Twi or a mix (`src/server/groq-interpreter.ts`).

- Groq only drafts. The server and the app check the draft, and the person confirms and approves as before.
- Phone, account and reference numbers are hidden before the words leave the server; PIN-like text never leaves the phone.
- The keyword rules answer first; Groq is asked only when they aren't sure. The free key's limits are small (seen on this key: 100 requests a day per model and 8,000 tokens a minute; each Groq request uses about 2,000), so this saves them for the sentences that need AI. Over the limit on `openai/gpt-oss-120b`, `openai/gpt-oss-20b` is asked (its own 100 a day).
- When Groq is busy, offline, out of free requests, or answers something that fails the checks, the rules' answer is used.
- To switch it on for the live site, add `GROQ_API_KEY` in Render → the service → Environment. The key never goes in the code or a chat.
- Groq's terms: inputs and outputs are not kept by default (temporary abuse or error logs up to 30 days) and not used for training. Turn on Zero Data Retention in Groq's Data Controls to stop even those logs.
- Claude (`ANTHROPIC_API_KEY`, paid) still takes priority if it is ever set.

## Before launch (VF_PRELAUNCH=1)

The same real app and an empty database, for using it before Hubtel is connected. It needs
SITE_PASSWORD (12+ characters) and PUBLIC_URL. Without SMS the sign-in code is shown on screen;
with no VF_INVITED_PHONES any Ghana number can sign up (the password guards the site); backups
are optional; and with no Hubtel keys, payments use MTN's sandbox (test money, named "test money
until launch"). Everything else is real mode as below. Remove the setting at launch: then every
check above applies again.

## What's different from the test site

- **No demo data:** a new person starts with no accounts, activity or rules.
- **Sign-in:** the code goes by SMS and never appears in the app. Numbers not on the invite
  list are refused and get nothing. If the SMS can't be sent, the app is told and the code is
  withdrawn.
- **Fees** come only from the agreement with each provider; a payment at a provider without an
  agreed fee is refused, never guessed.
- **Not available yet** (the app is told "not available yet", nothing made up is shown):
  - bill, airtime and data payments (need a billing partner);
  - cash deposits and withdrawals with agents (need the agent network);
  - the staff portal (staff sign-in needs an email service, not chosen yet);
  - smart rules and business revenue sweeps. Hubtel doesn't share wallet balances and asks the
    person to approve every collection on their phone, so a rule could neither see when to run
    nor move money on its own. The Automation tab and the Home rules card are hidden, the
    server answers `/automation/` with "not available yet", and asking the assistant for a rule
    gets the same plain answer.
- **Balances:** where the network doesn't share a balance, the app says "Balance not shared",
  never a made-up GH₵0.00.
- **Bank transfers:** the Hubtel connection pays mobile money numbers only; asking to send to a
  bank account gets "Sending to bank accounts isn't available yet" before any bank details are
  asked for.
- **Connection check:** `npm run hubtel:check` on the server checks the keys, allow-list and both
  account numbers without moving money (docs/GO-LIVE.md step 5).
- Agent float checks report "no figure from the network" until a network reports floats.

## Status

Built and tested (`tests/live.test.ts`, `tests/hubtel.test.ts`, `e2e/live.spec.ts`). The Hubtel
connection is built from Hubtel's documentation ([HUBTEL.md](HUBTEL.md)). It can't run for real
until there is a Hubtel merchant account with keys, the server is on Hubtel's allow-list, and
Hubtel and the lawyer confirm the money flow.

### Networks and bills (before a payment partner)

- **MTN MoMo (*170#), Telecel Cash (*110#), AT Money (*110#).** The chat asks once which network the
  person's mobile money is on (three buttons) and remembers it on that phone. "…with Telecel" in a
  request, or "My network is AT", changes it. Never guessed from a phone number.
- **Steps shown:** MTN's and Telecel's send steps come from their own pages. AT doesn't publish its
  menu, so the card shows the details to type and the person follows AT's menu.
- **Android app:** fills in the menu by itself on MTN only. On Telecel and AT it dials the code and the
  person goes through the menu, until it has been tried on those networks.
- **Bills:** MTN: *170# → MoMo Pay & Pay Bill → Pay Bill → the biller (mtn.com.gh). Telecel: *110# →
  Make Payments → Pay Bill (telecel.com.gh); for ECG Telecel's help points to Telecel Play. AT: *110#,
  the person follows the menu. The card shows the bill, meter or account number and amount to copy.
- **Other codes:** data MTN *138#, Telecel *700#, AT *111#; airtime balance MTN *124#, AT *504#.
  Telecel has no confirmed airtime-balance code, so the assistant says so instead of guessing.
- Sources: src/rails/catalog/ghana_ussd_catalog.json (checked 19 Dec 2026) and app/src/voice/ussd.ts.

### Banks (before a payment partner)

- "Send 200 cedis to Ecobank account 1021300040506" opens the person's **own bank's USSD menu**,
  with the recipient bank, account number and amount on the card to copy. The chat asks once which
  bank they send from (common banks to tap, or any name typed) and remembers it on the phone;
  "…from my Absa" picks it in the request. "My GCB balance" opens the bank's menu too.
- Only codes the bank catalog allows (src/rails/catalog/ghana_banks_catalog.json, checked 19 Dec
  2026): 20 banks and GhanaPay; Standard Chartered, Societe Generale, UMB and Fiaseman are left out
  (not found or conflicting). Codes known only from news reports or public lists say so on the card.
- Banks don't publish their menu steps, so the person follows the bank's menu (transfer to another
  bank, GIP). Their bank's USSD must be set up for their account. PINs go only into the bank's screen.
- The Android app dials the bank code; it never fills in a bank's menu. No banking app is ever opened,
  logged into or tapped by the app.

### Cash with agents (before a payment partner)

- "Withdraw 200 cedis" / "Deposit 50 cedis" show the safe way with an authorised agent of the person's
  own network: approve only on your own phone and only your amount, count the cash, wait for the
  network's own message. Nothing is dialled by itself; cash-out has a button to open the MoMo menu if
  the agent asks the person to start it.
- No network publishes its cash-out menu steps, so none are given. Telecel's ATM cash-out (*110# →
  Withdraw Cash → From ATM, voucher for 10 minutes, Ecobank and Absa ATMs) is shown on Telecel.
- No agent list or map: no network shares one with the app, and none is made up.

### Money reminders (real mode's automatic rules)

- "Remind me to send Ama 50 cedis every Friday at 6pm", "Every month on the 1st send 500 cedis to my
  landlord", "send my mum 20 cedis every morning". Daily, weekly (a weekday) or monthly (days 1 to 28),
  at a time (9:00 if none is said). Ghana time is UTC. Up to 10 per person. "My reminders", "stop
  reminder 2", "stop all my reminders".
- At the time the server pushes an alert to the person's phones (alerts on in Profile); tapping it opens
  the chat with the request typed in (?ask=…). The person confirms and approves as usual. A reminder
  never sends money and never holds a PIN or code (refused).
- The server checks every minute and once at start-up (src/server/money-reminders.ts, table
  money_reminders, migration 35). A reminder missed by more than a day (server down) isn't sent late;
  it moves to its next time. With amounts hidden, the lock screen shows only "Your money reminder".
- Automatic rules that move money by themselves ("keep 1000 in MTN, move the rest") still need a
  payment partner; the assistant says so and suggests a reminder.

### Activity for menu payments (real)

- Every send, bill, bank transfer, loan, data bundle or cash request started in the chat through a
  network's or bank's menu is kept in Activity (src/server/menu-activity.ts, migration 36): what,
  to whom, how much, which network and code.
- It ends with the network's own message when the Android app reads it ("Payment … successful"),
  or with the person tapping "It went through" / "It didn't" (on the card and in Activity). The
  network's answer can't be overwritten by a tap. Balances and browsing aren't kept. Never a PIN.

## Wallet linked for free from MoMo messages (23 Dec 2026)

No payment partner is needed to link a MoMo wallet. The networks already text every transaction
(amount, who, transaction ID, new balance):

- **Android app (0.4.7+)**: Money tab → "Link my MoMo wallet (free)". The phone asks for SMS
  permission; only messages from the MoMo senders are forwarded (allowlist in
  `android/.../sms/MomoSms.kt`, to confirm against the owner's phone), never other texts, and any
  PIN/OTP/code text is dropped on the phone and again on the server. The last 30 days are read once,
  then new messages as they arrive. "Unlink" stops it and deletes everything read.
- **Website**: paste a MoMo message in the chat.
- **Server** (`src/server/wallet.ts`, migration 41): re-reads every message (`src/momo-sms.ts`,
  labelled fields only) and keeps only the facts, never the text. The balance shown is always the
  network's own figure with the time of its message. A message confirming a payment started in the
  app marks it as gone through (by the network) and it is counted once in spending and limits.
