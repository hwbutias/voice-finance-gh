# Progress against the PRD

This follows the PRD's own release roadmap (§40) and its prototype checklist
(§41). Each line is one step we build, test and explain before the next.

Legend: ✅ done · 🟡 partly done · ⬜ not started · ⛔ blocked on a decision or partner
(not something code can settle)

## Phase 0: research and validation
⛔ User research, competitor testing, Twi speech benchmarking. This is work for
people, not code. We keep the open decisions listed at the end.

## Phase 1A: mobile interface, onboarding and simulated accounts
- ✅ Mobile-first interface, light/dark themes, English and draft Twi text
- ✅ Home: total balance, accounts, rules, recent activity (real payments on the dev API server; demo list in the local demo)
- ✅ Simulated accounts (MTN MoMo, Telecel Cash, AT Money, GCB Savings)
- ✅ **Onboarding (AUTH-001):** welcome, language, phone number with a demo
  sign-in code (shown on screen, no SMS; expires, limited tries), mode (personal
  agent or business), privacy and terms summary (full legal
  text still to be written), microphone and contacts permissions. Declining
  contacts means names aren't looked up (numbers still work). Kept on the device
  for now; server accounts come with "working app sign-in".
- ✅ **Connecting accounts (ACC-001):** add a Mobile Money or bank account (the
  provider asks you to approve on its own prompt; demo: Ecobank, number 1441 0001 2345),
  your own names, default account to pay from (ACC-04: the assistant uses it instead
  of asking, and the card shows it), connection status, reconnect an expired
  connection, disconnect (kept in history; rules that use it are paused). Works in
  the local demo and on the dev API server.
- ✅ **Activity tab:** every payment with filters (all, in progress, not completed),
  payment details (amount, fee, total, recipient with masked number, account,
  provider reference, timeline), "Check status with provider". **Status recovery
  (§36.1):** when the app opens, payments still in progress are checked with their
  providers (only asked, never re-sent) and the result is reported ("1 payment
  finished while the app was closed"). Demo list in the local demo, real history on
  the dev API server.
- ✅ **Profile tab:** masked phone and mode; language and light/dark; hide balances;
  manage accounts and see the default; microphone consent (withdraw any time) and
  spoken replies; contacts permission; privacy summary and "never asks for your PIN";
  switch to agent or business mode; sign out; delete my data on this
  device (theme and language kept). Server-side deletion and device management come
  with real sign-in.
- ✅ **Working app sign-in (prototype level):** on the dev API server, onboarding
  signs in with phone + one-time code (shown on screen: no SMS provider yet; stored
  only as a hash, 5 minutes, 5 tries, resend after 30 s) and gets a session for this
  device (30 days; only its hash is stored). Profile lists your devices and signs
  them out; sign out ends the session. The demo number 024 412 3456 opens the demo
  user's data; any other number starts an empty profile. The dev token still works
  for tools. The real identity provider, SMS and secure on-phone storage are still
  to be decided.

## Phase 1B: English/Twi assistant, recipient intelligence, simulated transactions
- ✅ Structured intent and validator (AI-001, §31)
- ✅ Typed assistant: Claude-ready, free demo rules by default
- ✅ English microphone with consent; spoken replies with mute
- ✅ Asks when details are missing; which account; which Ama; change the amount
  with fresh confirmation (§10.3)
- ✅ Cancel before submission; mic off during authentication; PIN/OTP blocked (§14)
- ✅ Contacts matched on the device; unsaved numbers verified by registered
  name (§12.1)
- ✅ Transaction lifecycle, pending/unknown handling, status checks, disputes (§13)
- ✅ **Bills, airtime and data (BILL-001)** by buttons (Home → Pay Bills, `?screen=bills`):
  demo catalogue (electricity prepaid/postpaid, water, TV, internet, airtime, data
  bundles), reference checked with the biller (name on record, amount due), source and
  fee, confirm, approve on the provider's prompt, receipt with a DEMO prepaid token,
  saved billers. Shown in Activity. Server: `src/server/bills.ts`, `POST /bills/prepare`.
  By typing/voice too (see the next item). Bill reminders: done (Phase 2A). Bills that pay
  themselves on a schedule need a provider's standing approval (⛔ as for unattended
  transfers, Phase 2B); school fees and other billers need a partner (⛔).
- ✅ **Several requests at once (§10.4):** "Send Ama 100 cedis, buy me 20 cedis airtime
  and pay my internet bill" becomes up to 3 separate requests. The assistant says the plan,
  then does one at a time ("Next" / "Skip"); each is confirmed and approved on its own,
  never as a batch. Airtime, data and bills by typing/voice open the Bills screen filled in
  (number, amount, matching or saved biller). If any request fails our checks, none is used.
- ✅ **Saved, favourite and recent recipients (REC-06, REC-08, REC-09):** nicknames
  ("Send GH₵50 to Mummy", "my landlord"), favourites, "the person I paid yesterday",
  "Save this person?" after paying, a Recipients screen (Profile), and a warning when the
  provider's registered name differs from the name the user expected. Kept on the device
  (PRD: match on the device); checked with the provider on every payment.
- ✅ **Bank accounts as recipients (REC-07):** "Send 200 cedis to GCB account
  1021300040506". The provider (through the bank) names the account holder before the
  card is shown; then the same confirm and provider-approval steps as any transfer. Only
  the last 4 digits are ever shown. A missing bank or account number is asked for, never
  guessed. Demo banks are real names (GCB, Ecobank, CalBank, Fidelity, Stanbic); every
  account number and holder is made up. Real bank lookups come from the payment partner
  (⛔ not chosen).
- ✅ **Saved bank accounts (REC-07 with REC-06):**
  - After a successful payment to a bank account, the app offers to save it with a nickname
    ("Rent"). The holder's name is the one the bank gave.
  - "Send 30 cedis to my rent" (or "my rent account") pays it. The bank names the holder again
    on every payment.
  - Kept on the phone like other saved recipients; screens show only the last 4 digits.
  - Profile → Recipients has a "Bank accounts" section: rename, favourite, remove.
  - Nicknames are unique across people and bank accounts.
  - Not yet: adding a bank account by hand. There is no separate bank lookup before a payment
    until a payment partner is chosen.
- ✅ **Receipts** for successful payments (TXN-07, BILL-05, §41 "Successful payment →
  generate receipt"): issued once, only after the provider confirms success (also when a
  pending payment settles later), numbered (RC-20261216-000001) and never changed. Shows
  amount, fee, total, who was paid (masked number, account or meter), network/bank/biller,
  the prepaid token (DEMO), from, provider reference. "View receipt" on the success card,
  Bills and Activity; Share (or copy) and Download as text. Marked DEMO, with "We never
  ask for your PIN". Stored in `transaction_receipts` (PRD §data model).
- ✅ **Customer cash-in/cash-out with an agent (CASH-001)**, customer side. Home →
  Withdraw, or say "Withdraw 100 cedis" / "Deposit 50 cedis" (opens the Cash screen filled
  in). CASH-01 voice and typing; CASH-02 the agent code is checked (suspended and unknown
  agents refused; wrong network, bank accounts and agents short of cash refused); CASH-03
  fee and total shown before confirming, cash-out approved on the provider's own prompt;
  CASH-04 status, "check again", Activity and receipts; CASH-05 agents near you for the
  wallet's network, and "Report a problem" (case number, never a PIN); CASH-06 the
  customer's reference (CO-/CI-…) plus the provider reference. The screen says "the agent
  can give you the cash" only after the provider confirms. A deposit needs no approval
  from the user: the agent sends it, and it shows as money in. Every agent is fictional;
  real agent registers come from the networks (⛔ no partner chosen). Not yet linked to
  the Agent mode ledger (that's the agent's own side).
- 🟡 **Twi:** screen text drafted and the mixed-language demo works. Native-speaker
  review is still needed (decision 4: requirement, work and "done when" in
  `docs/DECISIONS-NEEDED.md` §4; who does it is open).
  - ✅ Twi speech to text (decision 3: Khaya AI). In Twi, the microphone records on the phone
    (16 kHz mono WAV, Khaya's recommended format, ends by itself after a 1.2 s pause or 15 s),
    sends it to our server (`POST /speech/transcribe?language=twi`, signed in, 10 a minute per
    user, 1 MB cap), which calls Khaya with its key (`src/speech/khaya.ts`, built from
    docs.khaya.ai) and returns only the text. Nothing is stored or logged. Only on when
    `KHAYA_API_KEY` is set; `/speech/status` tells the app. The consent sheet says where Twi
    recordings go. Checked in a browser with Chromium's fake microphone and a stand-in Khaya
    (`e2e/twi-speech.spec.ts`): the 16 kHz WAV reached it with the server's key, and the Twi
    text was answered. Also checked against the real Khaya service (free plan): Khaya's own Twi
    voice saying "Me sika sɛn?" was played into the browser's fake microphone, came back as
    "Me sika sɛn", and the app answered with the balances in Twi. Not yet: the `eval/`
    benchmark with real speakers.
  - ✅ Spoken Twi (Khaya AI's voice). Replies in the conversation, spoken alerts and the
    onboarding steps are read in Twi with Khaya's female voice when the server has the key
    (`POST /speech/say` → MP3; `app/src/voice/twi-voice.ts`). English stays on the phone's own
    voice (free). Amounts are read as words ("sidi 1250", "sidi 12 ne pesewa 5", drafts for
    review); hidden balances are never sent or read. Recent sentences are cached on the server
    and the phone, so repeats cost nothing. Limits: 20 sentences a minute per user, and 20 a
    minute shared by everyone not yet signed in (onboarding reads aloud before sign-in); 400
    characters each. Checked with a stand-in in the browser tests, and against the real Khaya
    voice: the balance answer came back as a 6.7-second MP3 that Chromium played. The
    Insights, Business and Agent ask boxes (and "Read aloud" in Insights and the business
    report) speak Twi the same way, and their microphones listen through Khaya in Twi
    (`sayIn` in `app/src/voice/voice-out.ts`). Without a Twi voice they stay quiet in Twi,
    never reading Twi with an English voice; agent discreet mode and hidden balances still
    keep answers silent. Checked in the browser tests with the stand-in. Their example
    questions are Twi drafts too, each checked to be understood the same way as the English
    one (`app/src/examples.test.ts`).
  - ✅ Review pack (`docs/twi-review/`, `app/src/review/`). `npm run twi:export` writes a
    spreadsheet (CSV, opens in Excel or Google Sheets) of all 1,278 Twi texts beside the
    English: 1,091 to change freely, 122 with gaps the app fills ({name}, {amount}), and 65
    examples that change with the situation (one/many, notifications, the spoken sign-up),
    which a developer updates by hand. The reviewer marks each row OK, Changed or Question.
    `npm run twi:check -- sheet.csv [--write]` reads it back: it refuses a sheet damaged by
    saving (ɛ and ɔ lost), an edited id or a correction missing a gap; warns when a word like
    PIN or a number is dropped or the text is much longer; lists questions and rows for a
    developer; and with --write saves accepted changes, which the app applies over the
    drafts (checked in the production build). The sheet now also holds the assistant's
    spoken replies (every reply type, 1,421 rows in all), and the guide says which parts to
    review first (safety, voice, sign-up, notifications).
  - ✅ Listening sheet (`docs/twi-review/twi-listening.csv`, `app/src/review/listening.ts`):
    the 58 Twi words the assistant listens for, each with its meaning (a test checks every
    word is really in the rules), and the 16 Twi test sentences. The reviewer corrects
    spellings, adds other ways people say things, and rewrites sentences that aren't natural.
    `npm run twi:listening-check -- sheet.csv [--write]` reads it back: corrected sentences
    replace the test text (the draft is kept), each extra way becomes a new test case, and
    word changes are listed for a developer to make in the rules. Tried on a filled-in
    example: the test kit still scored 100% with the changes. Reviewed so far: 0, waiting on
    a native speaker (decision 4).

## Phase 1C: provider sandbox integrations
First sandbox: **MTN MoMo Open API** (momodeveloper.mtn.com, self-serve and free). Kowri UAT
(the addendum's first choice) is ⏸ deferred. Its WebPOS documentation is now read
(`docs/PROVIDER-CONTRACT.md`): it only collects into our own merchant account, with no payout,
bill payment, name check or refund, so on its own it can't carry the app's payments. It also
needs credentials from a Kowri rep.
- ✅ Provider contract (`src/provider/contract.ts`, `docs/PROVIDER-CONTRACT.md`): 15 checks every
  provider must pass before the app may use it (no invented names, amount + fee = total,
  approval on the provider's prompt and never a PIN here, nothing sent before approval or
  after a decline, one debit per payment even with three sends at once, delayed payments
  keep their reference, failed payments debit nothing, standing approvals, and answers
  within 30 seconds). All simulated providers pass; deliberately broken providers are
  caught on the right check. Sandboxes that choose outcomes by test number (like MTN's) are
  supported. `npm run provider:contract -- demo:<provider> | mtn-sandbox`.
- ✅ MTN MoMo sandbox adapter (`src/provider/mtn-momo.ts`, `docs/MTN-MOMO.md`), built only from
  MTN's documentation and OpenAPI definitions. The sender approves on MTN's own prompt
  (Collection request to pay), then the recipient is paid (Disbursement transfer), and the
  sender is refunded automatically if the payout fails. MTN refuses a reused reference, so no
  step can happen twice. It adds an account by checking the number is active, shows the
  registered name from MTN, and checks status. The dev server offers it under "Add an
  account" once the two subscription keys are set, creating its own sandbox API users.
  Passes the contract against a stand-in that follows MTN's documented sandbox, and works
  end to end through the app's API.
- ✅ MTN payments survive a server restart: each payment's references are kept in the database
  (migration 24), so one approved just before a restart is paid out once, or refunded, after it.
  Checked in the browser by restarting the server while the approval screen was open.
- ✅ Run against MTN's real sandbox (18 Dec 2026), with the two subscription keys set as
  environment variables:
  - Provisioning: the server created both sandbox API users and keys with MTN's provisioning
    API and saved them in `.env.momo` (git-ignored, owner-only).
  - Contract (`npm run provider:contract -- mtn-sandbox`): 12 passed, 0 failed, 1 skipped,
    2 not offered. This is the same result as against the stand-in. C05 (balance) and C15
    (standing approvals) are not offered. C13 is skipped because the sandbox can't make a
    payment wait and then settle it. C13 must pass before going live. MTN returned the
    registered name "Sand Box" (C03), and a declined prompt and a failed payout both debited
    nothing (C09, C14).
  - In the browser (`npm run dev:full`, data from "Dev API server"): signed in, added
    024 555 0101 under Accounts → Add an account → MTN MoMo (sandbox). MTN said the number was
    active. Then typed "Send 5 cedis to 055 880 0487". The confirm card showed the recipient as
    "Sand Box" (Verified), fee GH₵0.00, total GH₵5.00. After "Confirm and authorise" and
    "I've approved it", the app showed "Payment successful" with MTN's transfer reference. The
    payment's collect, payout and refund references were saved in `momo_payments`.
- ⏸ MTN standing approvals (pre-approval): MTN's documentation was checked
  (`docs/MTN-MOMO.md`). Not built: an MTN pre-approval has no amount limit, the debit call isn't
  documented, and the sandbox can't show the difference. Questions for MTN are listed there.
- ✅ MTN automation that asks each time (instead of a standing approval). A rule on an MTN
  account switches on without any pre-approval at MTN. When money arrives, the rule only
  *prepares* the transfer (recipient checked, fee quoted) and sends a "Approve a transfer"
  notice. Nothing moves until the user opens it, taps "Confirm and get the prompt" and approves
  MTN's own prompt on their phone; "Don't move it" calls it off. An expired quote is checked
  again and shown before re-confirming. Same request-to-pay plus payout already proven in the
  real sandbox. Limits: MTN only pays MTN wallets, so the destination must be an MTN number
  the source can verify. **MTN's API gives no notice when money arrives and no customer
  balance**, so in this build the trigger is simulated (`/dev/incoming` with
  `balance_after_minor`); a real trigger needs a source of that information (open decision).
  Tests: `tests/automation-each-time.test.ts` (9, real MTN adapter against a fake MTN server)
  and `app/src/activity/store.test.ts`. Checked in the browser with the MTN stand-in: rule shows
  "Asks you each time" and "Runs until…"; notice → panel → confirm → "I've approved it" →
  Successful with MTN's reference; a second transfer cancelled.
  A cancelled payment now shows a grey "Cancelled" badge (it was a red "Failed"), since
  nothing moved; the Activity "Failed" filter no longer counts it.
  Notices name both accounts with their masked numbers when they share a name
  ("MTN MoMo (024 ••• 0101) from MTN MoMo (024 ••• 1250)").
- ✅ "Check now" for MTN rules (decision 9). MTN reports no balance, so the user types the
  one their phone shows; the rule prepares a transfer for approval (one waiting at a time), with
  no "money received" notice. Tests: `tests/automation-each-time.test.ts`. Checked in the browser
  with the MTN stand-in: GH₵80 → nothing to move; GH₵260 → GH₵160 prepared, a second tap points
  to the waiting one, then approved → Successful.
- ⬜ Production: decision 1 made (own Bank of Ghana licence; preparation pack in
  `docs/LICENCE.md`) and decision 2 made (Hubtel first, comparison in
  `docs/DECISIONS-NEEDED.md`); decision 3 made (Khaya AI for Twi speech, free plan first); decision 6 made (Hubtel SMS for sign-in codes); decision 8 made (production on managed servers in an Accra data centre, as the Bank of Ghana CISD 2026 keeps customer databases in Ghana; Render for testing only; encrypted nightly backups, restore drills and the server guide `docs/DEPLOY-GHANA.md` are built); decision 12 made (data retention periods, `docs/RETENTION.md`, lawyer to confirm; the daily clean-up job, the privacy-screen periods and account closure are built); the category, the Hubtel agreement and documents are still to do. Collecting and paying out needs a licence or a
  licensed partner, plus MTN Ghana onboarding (GHS, IP allow-list, https callbacks) and
  agreed fees.
- 🟡 Real mode, all 3 steps built; waiting for Hubtel's account and keys (`VF_MODE=live`, `src/server/live.ts`, guide `docs/REAL-MODE.md`):
  - Step 1, the server with real providers only. No demo data, no stand-ins, no test routes;
    sign-in codes by SMS only, to an invite list (`VF_INVITED_PHONES`), withdrawn if the SMS
    fails; fees only from provider agreements; bills, cash agents, agent mode and the staff
    portal answer "not available yet" instead of sample data; providers that only simulate the
    approval prompt are refused. It refuses to start until the SMS service, a real payment
    provider, backups, the https address, the real-mode app and a clean database are all
    there, and lists what's missing.
  - Step 3, the app in real mode (`npm run build:live`, built with `VITE_LIVE=1` into
    `app/dist-live`), as in the preview: a green Live badge instead of Demo; no prototype
    strip, data-source switch, demo labels, demo numbers, sample names or scripted sample
    phrases; buttons only for what works (Send; no Withdraw, Pay Bills or Request, no agent
    mode); the sign-in code comes by SMS and is never shown; uninvited numbers and SMS failures
    get a clear message; with one account the assistant doesn't ask which; the success message
    gives the amount and the total with the fee; asked for airtime, bills or cash, the
    assistant says plainly it isn't available yet. New Twi strings are unreviewed drafts.
  - Tests: `tests/live.test.ts`, sign-in and assistant unit tests, and the browser test
    `e2e/live.spec.ts` (the real-mode app on the real-mode API, with only the SMS service and
    one provider as test stand-ins): invite-only SMS sign-in, an empty start, connecting an
    account with approval on the phone, paying 5 cedis with approval on the phone, and no
    "demo", "simulated" or "prototype" anywhere on screen. Tried: 1,211 unit tests and 27
    browser tests passed; real mode refused to start and named all six missing pieces.
  - Step 2, the Hubtel connection (`src/provider/hubtel.ts`, `docs/HUBTEL.md`), built from
    Hubtel's documentation (`docs/hubtel/`): wallet name check on each network in turn (never
    guessing the network), collect with Receive Money, pay out with Send Money only after the
    collection status says Paid for the exact total, payout status check, Hubtel SMS for
    sign-in codes, a callback address that only records Hubtel's results (they aren't signed),
    and settings read from the server (`.env.example`; half a set is reported). Nothing is
    ever sent twice; a refused or unclear payout is flagged for the team
    (`npm run hubtel:review`) and never shown as "no money moved". Also fixed: "Check status
    with provider" now works while a payment is processing. Tests: `tests/hubtel.test.ts`
    (Hubtel's example replies), and the browser test now runs through the Hubtel code against
    a fake Hubtel. Tried: 1,238 unit tests and 27 browser tests passed; real mode with Hubtel
    settings starts once backups are set.
  - Go-live guide (`docs/GO-LIVE.md`): what must be in hand, the server differences, Hubtel's
    allow-list, the settings, letting only Hubtel reach the callback address, the first GH₵1
    payment between the team's own phones (and a decline), the daily review, and what to do
    when something goes wrong. Also: a decline now ends as "declined" (Hubtel's 2001 callback
    with an Unpaid status), and the daily review asks Hubtel about payments that ended in the
    app without a payout, in case one was collected anyway.
  - Real-mode audit with a Hubtel account (every screen walked in a browser): the balance
    card says "Balance not shared" (not GH₵0.00); smart rules and business sweeps are off
    (no balances, no standing approvals), on the screen, on the server and by voice ("Smart
    rules aren't available yet…"); bank account requests show "Can't pay this from here";
    the "couldn't understand" reply no longer says "tap a phrase" (there are none in real
    mode). Business records, invoices, reports and staff work from the user's own records.
    Tried: 1,243 unit tests and 27 browser tests passed, plus both real-mode browser tests.
  - Hubtel connection check (`npm run hubtel:check`): read-only lookups of an unused reference
    on both accounts tell apart wrong keys (401), not on the allow-list (403), unreachable, and a
    wrong account number; `--sms` sends one test text. Bank transfers say up front they aren't
    available yet (Hubtel's documents we have don't cover them).
  - Handover check (`docs/LAUNCH-READINESS.md`): every rule in the Hubtel handover package
    checked against the code, with evidence. New: the server finishes a payment the sender
    approved even if the app was closed (Hubtel's callback starts a status check at once;
    every minute, approvals waiting over five minutes are checked, for a day); the daily review
    also lists approvals waiting over a day and callbacks matching no payment, runs by itself
    at 07:00 (timer) and exits 2 when the team must act; `deploy/` holds the Accra server files,
    kept identical to the guides by a test. Tried: 1,261 unit tests, 27 browser tests and both
    real-mode browser tests passed (the fake Hubtel now sends its callback; one payout).
  - Daily review alerts and recovery: the review's exit code says what happened (0 nothing, 2
    the team must act, 3 Hubtel couldn't be reached for some, 1 failed); any failure texts the
    team (`VF_ALERT_PHONES`, Hubtel SMS, no customer data), also for the restore drill and the
    off-site copy; recovery steps in GO-LIVE §7. Fixed: cancel or a scam report could mark a
    payment cancelled while it was being paid out. Settings templates now match GO-LIVE step 3,
    and a test fails if any names a setting the code doesn't read. Decision 4's record written
    from the PRDs. Security addendum in `docs/SECURITY-REVIEW.md` (npm audit 0, no secrets).
  - Site (decided 18 Dec): real only. The Render demo is suspended (nothing deleted,
    auto-deploy off); the real site (no demo) is prepared for the owner's domain on the Accra
    server (README "Site", GO-LIVE "Your domain"). Demo mode stays in the code for tests only.
    Earlier that day the demo answered 502 from about 17:35 to 18:13; a fresh deploy fixed it.
  - Next (needs the user and Hubtel): merchant account and keys, the server on Hubtel's
    allow-list, an approved SMS sender name, a funded disbursement account, and written
    confirmation from Hubtel and the lawyer that collect-then-pay-out is allowed.

## Phase 2A: connected dashboard and automation simulator
- ✅ Unified balance with "couldn't reach" disclosure (UNI-001)
- ✅ Balance-limit rules, preview, limits, mandate approval, pause/resume/delete,
  emergency stop, history, automatic transfers sent once (AUTO-001/002)
- ✅ Circular rules rejected; duplicate provider events handled once
- ✅ Create a rule by voice/typing: the assistant only drafts it (`create_automation` with a
  `rule` draft, checked by `validateIntent`: the user's own accounts, two different
  accounts, no way to say "active"). "Review the rule" opens the editor filled in; unsaid
  parts stay empty and are pointed out. The user saves it and switches it on with the
  provider mandate themselves (§18.3).
- ✅ **Pause, turn back on, stop all, or change rules by voice** (§18 "activate, pause, resume,
  modify"; intents pause_automation / modify_automation). "Pause my MTN rule", "Turn my rule
  back on", "Stop all automatic transfers", "Change my MTN rule to keep 500" (Twi drafts:
  "Gyae me MTN mmara no", "San sɔ me mmara no"). The assistant changes nothing: "Open Smart
  rules" shows a card naming the matching rule(s) (by the account said, either side), and the
  user taps Pause / Turn back on / Pause all rules there, or "Change this rule" opens the
  editor filled in with only what was said, unsaved. No match says so. Tests: keyword rules,
  intent checks (a rule action only on pause_automation), the session handoff and rule
  matching. Checked in a browser against the dev API: pause → paused, back on → active,
  change → editor with 500 (rule unchanged until saved), no Telecel rule → says so, stop all.
- ✅ **Notifications** (§41, TXN-08, AUTO "history and notifications"): the server stores one
  per event (migration 11, dedupe key) when a payment succeeds, fails, is delayed (with
  its reference: "don't pay again") or is reversed, money arrives (incoming notice or a
  cash deposit), or a rule moves money, fails, is skipped (daily limit, fee) or is
  stopped (approval expired). Only names, masked numbers and amounts are kept. Bell with
  unread count, Notifications screen (open one → the payment or Rules), mark read/all
  read. Optional alerts on this device (the browser's notifications, off until turned
  on); with "Hide balances" on they never show amounts. The in-browser demo has labelled
  demo notices plus its own automation. SMS needs a provider.
- ✅ **Spoken alerts** (voice is primary): "Read new alerts aloud" on the Notifications screen,
  off by default. While the app is open, new notices are read with this phone's own voice
  (free, no speech service): up to two in full, then "and N more". Never while the assistant
  is open; never amounts while balances are hidden; Twi only with a Twi voice: Khaya's when
  the server has it on, otherwise the phone's (most phones have none, so the switch says
  alerts are shown, not read). Turning it on says a short
  sample. The screen re-checks when the browser finishes loading its voices.
  `app/src/notifications/spoken.ts`, tests in `spoken.test.ts` (5). Checked in a browser with
  a recording voice: the sample, "Money received. GH₵50.00 arrived in MTN MoMo." after money
  arrived, nothing after turning it off, "Money arrived in MTN MoMo." with balances hidden,
  and the Twi note.
- ✅ **Web push** (decision 7: web push now, Firebase later for a native app). "Alerts on this
  device" also signs the phone up for alerts while the app is closed (`src/server/push.ts`,
  `app/src/sw.ts`, migration 26). Each new notice is encrypted for each phone (RFC 8291), with
  no amount sent when amounts are hidden; a phone the push service says is gone is forgotten.
  Tapping an alert opens its payment. Tests: `tests/push.test.ts` (8, decrypting each message
  as the phone would). Checked in full Chromium: the service worker registers, alerts show
  while the app is closed (English, and Twi with "Sika" in place of the amount), none while it
  is open. Headless browsers can't sign up with a real push service, so delivery to a real
  phone is still to be checked once the app runs on https (Render).
- ✅ **Hosted test site** (decision 8: Render for testing on real phones; suspended 18 Dec 2026, real only). `npm run
  build:site` and `npm start` (`src/server/site.ts`) serve the built app and the API (under
  `/api`) from one port. Nothing opens without the site password (`SITE_PASSWORD`, a cookie
  for 30 days; wrong tries are limited per address), then the normal phone sign-in; no demo
  token. Security headers (no framing, HSTS, nosniff, no referrer), files only from the app
  folder, long caching only for hashed assets. Phones that had alerts on sign up again on
  opening (the free host's database can reset). Tests: `tests/site.test.ts` (6). Checked
  locally in a browser: password page, wrong password, then sign-in with the on-screen code
  to the home screen. **Deployed** to Render (free plan) at
  https://voice-finance-test.onrender.com and checked there the same way, plus a typed
  request answered by the server. Its database resets when the free plan sleeps or redeploys.
  MTN's sandbox is connected there too (the subscription keys and the sandbox API users are
  set in Render's settings, so a restart makes no new API users). Checked on the live site:
  added the MTN sandbox account (MTN found the number), then "Send 5 cedis to 0558800487
  from MTN MoMo sandbox" → confirm → approve → "The provider has confirmed it". Test money
  (EUR in MTN's sandbox) only.
- ✅ **Bill reminders** (AUTO "recurring bills"): on a saved biller, "due on day D of each
  month, remind me N days before" (days 1-28, so no month is skipped). One "Bill due"
  notification per due date, created when notifications load (no scheduler needed);
  tapping it opens that biller on the Bills screen. It only reminds: paying still needs
  the user's confirmation and the provider's approval. Removing the saved biller removes
  its reminder. Migration 12.

## Phase 2B: authorised automation integrations
- 🟡 MTN MoMo (sandbox): rules that ask each time, with the user approving every transfer on
  MTN's prompt (see Phase 1C). Not unattended: no provider here offers a usable standing
  approval with limits, and MTN gives no incoming-money notices or balances, so the trigger
  is simulated.
- ⛔ Unattended transfers need a provider with real mandates (limits, expiry, revocation).

## Phase 3A: agent and business dashboards
- ✅ Agent dashboard: float, cash, cash-in/out, commissions, alerts, reconciliation
- ✅ Agent voice commands (§19.1), discreet mode: "Ask or give a command" box (type, or
  speak when the microphone is allowed) for float (one network or all), today's earnings,
  float alerts, reconcile, and cash-in/out ("Deposit 500 cedis into 0244123456" opens the
  sheet filled in; the network guessed from the number is flagged). Discreet mode masks
  numbers and stays silent. Nothing is recorded until the agent taps Send to network.
  `src/agent-commands.ts`, `app/src/agent/commands.ts`.
- ✅ **Business mode (BIZ-001)**, in parts:
  - ✅ Part 1: business profile (set up at sign-up or from Profile), sales and expenses with
    categories and how they were paid, kept apart from personal payments. Records are never
    edited or deleted: a wrong one is cancelled with a reason and stays visible. Summary for
    today / this week / this month shows "money in minus money out", never called profit, and
    says what may be missing (no expenses, days with nothing recorded, cancelled records).
    `src/business.ts`, `/business/*`, migration 13.
  - ✅ Part 2: customers, invoices (numbered INV-0001…, items, due date, the owner's own "how
    to pay" text), payments on invoices (each recorded as a sale with a receipt number
    RCT-0001…, never more than is owed), what each customer owes and what is overdue,
    payment requests and receipts as text the owner shares (Share, Copy, SMS). An invoice is
    not income until paid. Invoices are cancelled, never edited or deleted, and only without
    payments. `src/business-invoices.ts`, `/business/customers`, `/business/invoices`,
    `/business/receipts/:id`, migration 14. A provider "request to pay" needs a partner.
  - ✅ Part 3a: reports, export and voice summaries. Report tab for today / this week / this
    month / last month, compared with the period before (or says there's nothing to compare),
    with invoices issued, collected and owed. "Download records (CSV)" (safe against
    spreadsheet formulas) and "Read the report aloud". Ask by typing or speaking: sales,
    expenses (by category), money in minus money out (never called profit, with what's
    missing), who owes you, overdue invoices; "Record an expense of 20 cedis for transport"
    only fills in the form. Keyword rules, no AI service. `src/business-reports.ts`,
    `src/business-commands.ts`.
  - ✅ Part 3b-1: business accounts and revenue sweeps. Any connected account can be marked
    for business (ACC-10, UNI-04; tagged "Business" in Accounts). Business mode shows those
    accounts' balances (and says when a total is incomplete). "Sweep sales to the bank" opens
    the existing automation rule editor filled in (business wallet → bank); nothing moves
    until the owner turns it on and approves on the provider's prompt. Migration 15,
    `PATCH /accounts/:id {purpose}`.
  - ✅ Part 3b-2: employee permissions. The owner adds staff by phone number with a role
    (Profile-style "Staff" sheet in the business header). The first role, Sales clerk, records
    sales and expenses and sees only their own records: no totals, reports, invoices,
    customers, balances, exports, staff list or cancelling. Staff sign in on their own phone
    with their own number and one-time code (no shared logins; the app never asks for a PIN
    or password). The server checks the role on every request (`403 owner_only`), so removing
    someone takes effect at once. Each record keeps who recorded it, and the owner sees
    "Recorded by …". Staff are removed, never edited or deleted. `src/business-staff.ts`,
    `/business/members`, migration 16. In "On this device" mode the owner can keep the list,
    but only the dev server lets staff sign in. More roles (e.g. a manager) are not in the PRD
    yet and are not added.

## Phase 3B: live agent integrations
⛔ Needs partners.

## Phase 4: advanced intelligence
- ✅ **Spending insights (INS-001)**, in parts:
  - ✅ Part 1: Insights screen (Home → "Where your money went", or `?screen=insights`) for this
    week / this month / last month: money in and out, fees, money moved between your own
    accounts (not counted as spending), spending and income by category as ranked bars with
    the change on the period before, who you paid most, regular payments (same payee, about the
    same amount, in 3+ months), and what's unusual for you (a payment far above your usual for
    its category, or a category well up). It always says what's missing: payments still in
    progress, failed ones, records that start part-way, nothing to compare with, DEMO history,
    and that cash and other accounts aren't seen. Categories come from fixed rules; the user
    can correct any payment's category and undo it. Counted from payments made in the app and
    statement lines (money received, which is now kept, and four months of DEMO history for
    the demo user). No AI service. `src/insights.ts`, `src/insights-demo.ts`,
    `/insights/summary`, `/insights/movements`, migration 17.
  - ✅ Part 2: ask box on the Insights screen (typed or spoken) for questions such as "How much
    did I send to my mother last month?", "How much did I spend on transport?", fees, money
    received, unusual, regular payments and a summary, in English and Twi (keyword rules, no AI
    service). Family words (mother, maame, ɛna…) match payees named that way. Answers say what
    they can't see and mention only the payments still in progress that belong to the question.
    The home assistant hands money questions over ("Open Insights" asks it there). "Read the
    summary aloud" and spoken answers are never read while balances are hidden; Twi answers
    are read with Khaya's Twi voice when the server has it (decision 3), otherwise shown only. "Download statement (CSV)" for
    the period: oldest first, money out negative, fee, category, payee, account, status, DEMO
    marked, spreadsheet-safe. `src/insight-commands.ts`, `app/src/insights/answers.ts`.
- ✅ **Cheapest-route payments (ROUTE-001)**, in parts:
  - ✅ Part 1: when the user doesn't name an account, the assistant finds the recipient
    first, then asks every linked account's own provider to quote the payment and compares the
    routes on fee, balance (amount plus fee must fit), whether the provider answers, its
    per-payment limit, how soon the money arrives, and the user's default (wins a tie). "Which
    account?" lists them best first with the fee and arrival, marks the cheapest, and shows why
    the others can't pay. With a default account, the card says so and offers a cheaper one
    when it saves at least GH₵0.50 ("Pay from GCB Savings instead": the first payment is
    cancelled and a new one prepared). If the default can't pay, the others are offered instead
    of failing. A named account is used as said. The card always shows the account, how it was
    picked and the arrival time. Never switched silently. Read-only quotes: nothing is prepared
    by comparing. Demo fees and limits are made up. `src/routing.ts`, `POST /payments/routes`.
  - ✅ Part 2: asking for the cheapest ("Pay my electricity bill using whichever account charges
    the lowest fee", "from the cheapest account", Twi "akawnt a ka a ɛsua koraa"): a new
    optional intent field, `source_preference: "cheapest"`, from the keyword rules (and in the
    AI schema, unused). A named account wins over it. For a transfer, the cheapest account that
    can pay is used, even over the default, and the card and the spoken summary say so ("From
    GCB Savings, the cheapest account, as you asked") before the user confirms. If none can pay,
    all are listed with why. Bills, airtime and data: the "Pay from" list shows each account's
    fee and arrival after "Find the cheapest account" (which selects the cheapest, in view);
    when the request asked for the cheapest, the first Continue compares and selects, the second
    goes on. The confirmation shows "Pay from" with "cheapest of N accounts". `POST
    /bills/routes`. Cash with an agent isn't compared: the money comes from the wallet on the
    agent's network.
- ✅ **Fraud and scam warnings (FRAUD-001)**, in parts:
  - ✅ Part 1: rule-based checks before a transfer is confirmed (`src/risk.ts`, no AI). Signals:
    a first payment to someone (caution), a registered name that differs (caution), a large
    first payment (GH₵1,000 or more), an amount at least 3× the user's usual for that person
    (with 3+ past payments, at least GH₵500), 3 or more payments within 10 minutes, and request
    words that match a known scam pattern ("sent by mistake, send it back", prize, someone
    posing as the network/bank/agent, doubling money, a fee to unlock money; English and draft
    Twi). The words are checked on the device; only the pattern code goes to the server. A
    caution is a short note. A high warning ("Stop and check: this could be a scam") lists the
    plain reasons and safety tips, says it is not proof, and Confirm stays disabled until the
    user ticks "I know and trust this person, and nobody is telling me what to pay". The
    server (and the in-browser demo) refuse to confirm without it. "Report a scam" stops the
    payment (nothing sent) and keeps a report (`fraud_reports`, status open). Every assessment
    is kept (`risk_assessments`, append-only except the one-time acknowledgement); a changed
    amount is re-checked and needs a fresh tick. Bills and cash aren't checked. Thresholds are
    made up. `POST /transactions/:id/report-scam`, `GET /fraud/reports`.
  - ✅ Part 2: account-takeover signs and safety controls (no AI). From the app's own security
    records (`security_events`): a phone that signed in less than a day ago, when the user had
    signed in elsewhere before, is a caution on its payments; if it signed in after 3 or more
    wrong codes in the hour before, a high warning. Signing in on another phone notifies the
    user ("New sign-in"). Two approvals declined on the provider's prompt in 30 minutes add a
    high warning; three pause sending for 30 minutes automatically, notify the user, and can't
    be undone by the user (it ends on its own or when an authorised reviewer lifts it). The
    user can pause sending themselves (1 hour, 24 hours, or until they turn it back on) from
    Profile → Safety and scams. While paused, payments, bills and cash withdrawals can't be
    prepared, confirmed or approved (423 `sending_paused`); money coming in, balances, history and
    rules between the user's own accounts keep working. The Safety screen also takes reports
    without a payment (including "someone else may be using my account"), lists the user's
    reports with their review status, and has safety tips. Saying or typing "I've been
    scammed", "report a scam", "freeze my account" or "Wɔadaadaa me" opens it at the report
    form. Authorised review: every report, automatic pause, and high-risk payment the user went
    ahead with is flagged (`review_flags`); a reviewer's decision is recorded once. The
    reviewers' own screens come with the admin portal (ADMIN-001). Extra verification beyond the
    warning and the provider's own prompt needs the identity provider (not decided). Records
    can't be deleted. `src/server/safety.ts`, migration 19.
- ✅ **QR and invoice scanning (IMG-001)**, in parts (no OCR or AI service: none is chosen):
  - ✅ Part 1: merchant QR codes. Home → "Scan a code to pay" reads a code with the camera or
    a photo (the browser's own QR reader, on the device; the photo isn't kept or sent), or
    from pasted text. `src/qr.ts` reads the EMVCo-style layout Ghana's QR codes use: it checks
    the check digits (a changed or cut code is refused), Ghana and cedis, the merchant, the
    name and town, an amount (dynamic codes) and a bill number or reference. Only the made-up
    `GH.DEMO.QR` scheme is supported; the real GhQR merchant template comes with the payment
    partner (GhIPSS participation, not decided). Merchants are billers (three demo shops), so
    the payment goes through the normal Bills steps: the provider checks the merchant and
    reference, then the user picks the account, checks the fee, confirms and approves on the
    provider's prompt. Missing details are shown ("Not in the code: you'll type it"). The
    merchant and reference can't be edited; a code's amount can't be changed. If the name on
    the code doesn't fit the registered merchant, a warning says swapped QR stickers are a
    known scam. An unknown merchant is refused. Text in a code is data only: nothing in it is
    followed. A scanned one-off isn't offered as a saved biller. Merchant payments count as
    "shopping" in Insights.
  - ✅ Part 2: bills and invoices. Scan → "Bill or invoice". A photo of a bill is checked for a
    QR code on the phone (read like a scanned code); otherwise the photo is shown on the phone
    (never uploaded) beside the form while the user types the details, and the screen says the
    writing in photos can't be read yet. The text of an SMS or email bill can be pasted:
    `src/bill-text.ts` finds the biller (its name or bill words), the account, meter, smartcard
    or invoice number (labelled, or the one number of the right length; a phone number is never
    used), and the amount (the "amount due" first). Each field says "Found in the bill: check
    it" or "Missing: please fill in"; several amounts or a wrong-length number are pointed out.
    Text is data only: a text asking for money to go to a phone number gets a scam warning and
    doesn't fill in the amount, and only the chosen biller can be paid. Everything stays
    editable, then the normal Bills steps (biller check, account, fee, confirm, provider
    prompt). Reading words in photos waits for an image or OCR service (not decided).

## Phase 5: accessibility and expansion
- ✅ Accessibility: large targets, contrast, screen-reader labels, text
  alternative, discreet audio.
  - ✅ Part 1 (`app/src/accessibility.ts`): adjustable text size and simplified mode, in
    Profile under "Easier to use", remembered on the device. Text size (Standard, Large,
    Larger = 100%, 118.75%, 137.5% of the browser's own size, so a larger phone or browser
    setting is kept) scales everything sized in rem; the few fixed pixel sizes were changed
    to rem, and the balance is capped to the card's width. Checked in the browser at Larger
    on 13 screens in English and Twi with nothing running off the side. Simplified mode:
    Home shows the balance, three large buttons (talk to the assistant; pay a bill or buy
    airtime; cash with an agent) and the last three payments; the bottom bar leaves out
    Automation. Nothing is removed from the app, and it's switched back in Profile.
  - ✅ Part 2 (`app/src/offline/`): offline drafts and a connectivity indicator. A coloured
    bar at the top says when the phone is offline ("Nothing can be sent until you're back
    online") and, once back online, how many payments are waiting. Offline, the assistant,
    payments, Bills and Cash don't start; they open "Payments to send later", where a payment
    can be written down (saved recipient or phone number, amount, account or "choose later",
    note; up to 20, kept on this phone only). Nothing is sent offline: "Review and send" is
    off until there's a connection, and then runs the normal steps (registered name, fee,
    confirm, provider prompt). If the connection drops at confirm, nothing is sent and the
    draft stays. A draft is removed once its payment is sent, pending or unknown, so it can't
    be sent twice. Home shows "N payments to send later" and says when balances can't load
    offline. Drafting is a form, not voice: there's no speech or language model on the phone.
- ✅ Low-data operation (`app/src/lowdata.ts`; §22.1, §44 "weak connectivity → low-data
  mode"). "Save data" in Profile under "Easier to use", remembered on the device; on by
  default when the browser sends its own Save-Data signal (Chrome Lite mode), until the
  person chooses. It changes what is fetched, never what is checked: the phone's own font
  is used, so the font files are never downloaded; notifications are checked every 5
  minutes instead of every 10 seconds; balances and payment history are reused for 3
  minutes, with "Refresh balances" on Home and "Check now" in Activity. After a payment,
  bill or cash withdrawal, history is fetched at once and balances on the next visit to
  Home. Payments still get the registered name, fee and provider prompt fresh. Measured in
  the browser over the same steps (API mode): fonts 2 → 0 files, notification checks in
  25 seconds 2 → 0, balance fetches on two returns to Home 2 → 0, history fetches on two
  visits to Activity 4 → 0. Not done: USSD handoff (addendum §3) waits for telco
  agreements; compressing images isn't needed yet, as nothing is uploaded.
- ✅ Smaller first download (`app/src/lazy-screens.tsx`). Screens most people don't open on
  every visit (business, agent, bills, cash, scan, insights, automation, profile, accounts and
  others) download only when needed: the first download went from 745 kB to 515 kB (204 to
  151 kB compressed). Home, the assistant, Activity, offline drafts and onboarding stay in it,
  so they still work offline. The rest are fetched quietly once Home is shown, except with
  "Save data" on. A screen that can't download (offline, never opened) says so, with "Back to
  Home" and a working "Try again". Checked in the browser: no screens in the first download,
  all fetched after idle, none with Save data on, the offline message, and Try again once
  back online.
  Later, the request checker (`src/intent.ts`) moved to the slim `zod/mini` with the same
  checks and messages: the first download is now 469 kB (138 kB compressed), under the
  500 kB build warning. Checked in the built app: an English payment, a Twi request and a
  rule draft typed to the assistant.
- ✅ Low-literacy onboarding (`app/src/onboarding/spoken.ts`; §22.1). Sign-up can be
  followed by ear and by picture: "Read this to me" on the welcome screen reads each step
  aloud as it opens, and every step has a large Listen button. Scripts are short, one action
  per sentence, and name the buttons exactly as they appear (a test keeps them in step).
  The typed phone number is read back digit by digit; the sign-in code is never read aloud
  (it could be overheard). Each step has a picture and progress dots, and at the end a
  choice of Simple (big buttons) or Full, with pictures. It uses the phone's built-in voice
  (free, no service): English always where a voice exists; Twi only with an Akan or Twi
  voice, never an English voice reading Twi. Most phones have no Twi voice, so the screen
  says so and suggests help from family or an agent. With Khaya's voice switched on (decision
  3), the steps are read in Twi on any phone. The Twi scripts are drafts for native-speaker review.
- ⛔ Feature-phone (IVR): needs telecom partners.

## Cross-cutting (§25, §41)
- ✅ **Internal security review** (`docs/SECURITY-REVIEW.md`, December 2026). Not the
  independent assessment the PRD requires before launch; it fixed what could be fixed now.
  Fixed: sign-in codes could be guessed by asking for new ones (now 10 wrong per number per
  hour pauses sign-in), unlimited codes per number (now 10 a day; migration 23), the same
  gap for staff plus an answer that revealed staff emails, two simultaneous requests that
  could send a payment twice (now one provider call per payment at a time; providers must
  be idempotent), and no Content-Security-Policy in the built pages (now added, checked in
  the browser). Open, needing decisions or hosting: identity provider and staff SSO,
  rate limits by address, session token storage, HSTS and frame-ancestors headers,
  encryption at rest, secrets, a separate production server, logging, and the professional
  penetration test.
- ✅ **Admin portal (ADMIN-001)**, in parts. A separate page (`app/admin.html`) and API
  (`/admin/*`, `src/server/admin.ts`), migration 20.
  - ✅ Part 1: foundation and fraud review. Staff sign in separately from customers (email
    and a one-time code, hashed; 5 tries; 8-hour sessions; sign-out; the same answer for an
    unknown email). No identity provider is chosen, so the code is shown in development;
    production needs single sign-on with a second factor. The PRD's eight roles (super admin,
    operations, compliance, fraud analyst, support, finance, technical, read-only auditor)
    get only the permissions in `src/admin/roles.ts`: everyone sees totals (Overview, no
    names or single payments); fraud analysts, compliance and auditors see the review queue
    with masked phone numbers and recipients; only fraud analysts decide (once, with a
    reason; lifting an automatic pause lets the customer send again); auditors, compliance
    and the super admin read the audit log; the super admin and auditors see staff access.
    There is no admin endpoint or permission to move money, change a payment, see or reset
    PINs, passwords or provider credentials, or sign in as a customer; staff and customer
    tokens don't open each other's API. Everything staff open or decide, every refusal and
    every failed sign-in goes into an append-only audit trail (`admin_audit`).
  - ✅ Part 2: read-only monitoring, all masked (`src/db/admin-monitoring.ts`). Payments:
    newest first with kind, masked recipient, provider and status; "needs a look" when not
    final after 15 minutes (my choice) or disputed/reversed; each one's history and what the
    provider said. Reconciliation per day: totals per provider (successful, amount, fees,
    failed, not final), and payments to check (our record and the provider's last update
    disagree, successful with no provider reference, or not final), plus agents' latest
    reconciliation. Customers: looked up one at a time by phone number or customer ID (no
    list of everyone; the searched number is masked in the audit log): linked accounts
    (masked), signed-in devices, rules, a pause, open reviews and recent payments. Agents:
    cash, floats per network (low ones highlighted) and reconciliation. Automation: rules by
    status, transfers planned and skipped (with reasons), failed transfers and suspended
    rules, last 7 days. Who sees what: payments (operations, finance, support, fraud
    analyst, compliance, auditor); reconciliation (finance, operations, auditor); customers
    (support, operations, fraud analyst, compliance, auditor); agents (operations, finance,
    compliance, auditor); automation (operations, technical, support, auditor). Every
    permission is "view" except recording a review decision; there are no write routes.
  - ✅ Part 3a (migration 21, `src/db/admin-support.ts`). Support cases and disputes: the
    problems customers report about a payment become cases (Unresolved / Disputes / Resolved),
    with the payment and what the provider said. Support and operations can take a case,
    move it (open, in progress, waiting on the provider), add notes and resolve it with an
    outcome (provider confirmed success, provider reversed it, agent resolved it, customer
    error, no fault found, referred to the provider) and a reason. Resolving records what
    happened; it never moves money (refunds and reversals happen at the provider). A resolved
    case is locked by the database; notes are append-only; a note or reason that looks like
    a PIN, password or code is refused. Finance, compliance and auditors read only. Language
    and AI: the assistant now records each request's outcome (understood, unclear, declined,
    too many, busy, unavailable, rate limited), language, assistant (rules or AI) and the
    intents found, but never the words; the page shows results over 7/30/90 days by
    language, assistant and day, plus spending categories customers corrected (technical,
    operations, super admin, auditor). No speech service is chosen, so there are no speech
    recognition figures yet (Khaya is connected now; figures need the benchmark). System health: database and schema version, server uptime and
    memory, open cases, and per provider the payments in 24 hours, success rate, payments
    not final and last provider update, with "needs a look" under 80% success or more than 3
    not final (placeholder thresholds; providers are simulated). Real alerting comes with
    the chosen cloud.
  - ✅ Part 3b (migration 22, `src/admin/controls.ts`, `src/db/admin-controls.ts`). Feature
    switches: technical staff and the super admin switch the assistant, new automatic-transfer
    rules, and bill/airtime/data payments off and on, with a reason kept in an append-only
    history; switched off, the customer API refuses only new requests of that kind (payments
    already sent are untouched) and the app falls back to buttons. Live provider connections
    and SMS/push are listed but locked (no partner or provider chosen). Service notices:
    operations (or the super admin) write a notice in English, optionally Twi, for all
    customers or those with one provider, for 1 to 14 days; a different person must publish
    it (four eyes, enforced by the database); customers see it at the top of Notifications;
    it can be withdrawn; once published its words can't change. Notices can't contain links,
    phone numbers or short codes, or ask for a PIN, since scammers copy official messages.
    Compliance: a register of what has to be assessed (Acts 987 and 843, licensing, KYC,
    AML/CFT, consumer protection, disputes, reporting, cybersecurity, agent authorisation,
    debit mandates, data retention); the compliance officer records progress and where the
    evidence is, with history; it decides nothing. Counts of account consents and mandates
    (active, expiring, expired, withdrawn), and a period report with counts only (payments,
    complaints and disputes, fraud reports, pauses and review decisions, refused staff
    actions and failed sign-ins), downloadable as CSV. Staff access: the super admin adds
    staff, changes a role and disables or re-enables access, each with a reason; no one
    changes their own access; a role change or disabling ends the person's sessions at once;
    staff records are never deleted. Who sees what: switches (technical, operations, super
    admin, auditor); notices (operations, support, technical, super admin, compliance,
    auditor); compliance (compliance, auditor, super admin). Every change is audited.
  - ADMIN-001 is complete in prototype form. For production it still needs single sign-on
    with a second factor, the chosen cloud's monitoring and alerting, and SMS/push for notices.
- ✅ Database with migrations; internal API; automated tests (1,099 unit and server tests)
- ✅ **Browser tests of the main flows** (PRD testing: E2E): `npm run e2e` (Playwright,
  `e2e/`, `playwright.config.ts`). Starts its own dev API on a fresh temporary database, the
  app, and the hosted site, on ports of their own; simulated providers only, no AI key, no
  outside service. 27 tests, about two minutes (18 Dec 2026), including real mode: a typed payment (choose account, confirm,
  approve) saved as successful, cancel, decline; rules by voice (pause, back on, stop all,
  change, no match, a drafted rule never saved by the assistant); spoken alerts (on/off,
  hidden amounts) with a recording voice; Twi and dark mode screens; the in-browser demo; the
  hosted site's password gate and phone sign-up to the home screen.

### Retention: last clean-up rules (done)
- Phones getting alerts that haven't opened the app for 90 days are removed (`last_seen_at`,
  migration 29; the app re-registers on each open).
- Bill reminders repeat monthly, so the "finished reminders" rule had nothing to act on; the
  table in `docs/RETENTION.md` says so.
- Only deleting money, fraud and complaint records after 5 years remains; the earliest are due
  in 2031.

### Decision 11: free during the pilot, counting use (done)
- Profile shows "Free during the pilot". The app counts which areas are opened (`POST /usage`,
  `feature_use`, migration 28): counts only, deleted after 12 months and on closure.
- Admin → Language and AI has a "Feature use" table.
- Tests: `tests/feature-use.test.ts`, `app/src/usage.test.ts`, `e2e/pricing.spec.ts`. The
  research and sources are in DECISIONS-NEEDED #11.

### Redesign: the "glowing night" look (done, 18 Dec 2026)
- Approved preview (10 screens, every orb state, light mode): the "Voice Finance new look"
  design canvas in Claude.
- Two sessions built it in parallel; the branch combines both: night tokens, `.glass` cards
  and `.glow-button` across the app, the companion orb on Home and in the assistant, Sora
  headings and a matching password page (63f3af2); plus a look for every assistant state
  (`ORB_LOOK`: needs a detail, prepared, approve on phone, done, didn't go through), the real
  app's tab title, a dark start with no white flash, and no Sora download in low-data mode.
- Dark first (light mode still in Profile → Appearance).
- Only real data: no sample people or balances were added. The real app's browser tab said
  "Voice Finance — Prototype (Demo)"; it now says "Voice Finance" (`LIVE_TITLE`,
  `app/vite.config.ts`).
- Checks: `app/src/components/voice/orb-look.test.ts`, the full suite, all browser tests (the
  real-mode test also checks the tab title and the dark start), and screenshots of the
  real-mode app from sign-up through a payment, in dark and light.

## 18 Dec 2026: real before launch, SMS, sign-in limits, new design (done)
- The site runs the real app before launch (VF_PRELAUNCH=1): empty start, no sample data, MTN's
  test system for payments until Hubtel, behind the site password.
- Real SMS sign-in codes through Arkesel (the owner's choice), built from Arkesel's API spec;
  live once ARKESEL_API_KEY and ARKESEL_SENDER are set. `npm run sms:check` checks the key and
  balance without sending. Team alerts use it too. (19 Dec: rechecked against Arkesel's current
  spec, no changes needed. `npm run sms:check -- --test-send 024XXXXXXX` does Arkesel's free
  sandbox send: checked like a real one, not delivered, not charged.)
- Sign-in limits: 10 code requests and 30 code checks per connection per 15 minutes, and an
  hourly ceiling on codes sent (VF_MAX_CODES_PER_HOUR, default 300).
- English replies use the most natural voice on the device (no forced en-GH tag, no novelty voices).
- The glowing night design (approved preview): midnight navy with blue, cyan, violet and mint
  light, dark by default with light mode kept, the AI companion orb on Home and in the
  assistant, glass cards and glowing buttons, Sora headings, a matching password page.
- Next: a paid voice service for one consistent natural English voice (the owner listens and
  chooses), Khaya for Twi speech, and the keys listed in LAUNCH-READINESS.

## 18 Dec 2026 (later): the chat is home (done)

The user's reference was Lebe (uselebe.com), a money assistant you chat with on WhatsApp. Ours is the app itself.

- In real mode, the first screen after sign-in is the conversation. It greets you and offers suggestions that only include what works today: send money, show my balance, how much did I spend this week, what can you do.
- Type in the box, or tap the mic in the bar to speak. The confirm card, the approval on the phone and the result all appear in the chat.
- The bar reads Chat, Activity, mic, Money, Profile. Money is the old home: accounts, balance and recent activity.
- Spending questions are answered in the chat from your own records, the same answers as the Insights screen. "Open Insights" is still there for the details.
- Fixed:
  - "What can you do?" no longer lists airtime, bills or cash while those need partners;
  - "What is my balance?" with no account said "Your balances: ." and now says to add an account;
  - sending with no account said "The provider is unavailable" and now says to add an account;
  - "you spent GH₵0.00, in 0 payments" now says nothing has been spent yet.
- Checks: 4 new unit tests (1,298 in all), and the real-mode browser test now starts from the chat home. All 27 browser tests passed.

## 18 Dec 2026 (later still): confirm like a person would (done)

Taken from the phone-assistant video the user shared (for everyone, not only blind users):

- **One plain sentence on the chat's confirm card:** "Send GH₵2.00 to Zelia Awini, ending 3690, on MTN Mobile Money? From … Fee …, total …. Reference: “Buy food”." It has two buttons, Cancel and "Send to Zelia", and the full table sits behind "Show details". Scam warnings and the name check always show.
- **Saying or typing "yes" or "no" works like the buttons,** in English and Twi (aane / daabi). A serious scam warning still needs its box ticked; a spoken "yes" isn't enough.
- **One optional question asks for the reference** ("transport", "school fees"), with quick picks, Skip and Cancel. It's asked before anything goes to the provider, and skipped when the request already said ("… for food", "… reference rent").
- **The reference is saved with the payment** (migration 33, plain words, at most 40 characters, never a long number). It goes to MTN in requesttopay's payerMessage and the transfer's payeeNote, and to Hubtel in the Description of both Receive Money and Send Money.
- **"Listening…" / "Understanding…" bar with Stop** at the top of the chat.
- **"Your network will ask for your PIN on your phone. I never see it."** That's the same rule as before: the PIN is only ever typed on the network's own prompt.
- Not taken from the video:
  - the floating bubble over other apps, and driving the USSD menu, need an Android app with accessibility permissions, not a website;
  - reading banknotes with the camera is for blind users.
- Checks: 1,309 unit tests (tests added for the rules, server, MTN, Hubtel and the question). The real-mode browser test now answers the question, sees the one-sentence card, and types "yes".

## 18 Dec 2026 (last): natural Ghanaian voices with Abena AI (built, off until a key is added)

PRD LANG-02 (Ghanaian English), BILL-07 (read the confirmation aloud), and the addendum's "evaluated multilingual speech services". The product owner chose to build it, with Akua (female) for English and Abena (female, Medium) for Twi.

- `src/speech/abena.ts`, built from Abena's own reference (abena.mobobi.com/playground/sdk/docs): `POST /tts/synthesize/` with `{text, voice, speed}`, Bearer key, a new Idempotency-Key for each sentence. The WAV comes back as base64. 429, 402 and 503 lead to replies shown on screen.
- Order: Abena first. If Abena fails, Khaya reads Twi. English falls back to the phone's own voice in the app. `GET /speech/status` now also says `englishVoice`.
- **Off until `ABENA_API_KEY` is set on the server.** Until then nothing is sent to Abena. When on, each spoken sentence (names and amounts included) goes to Abena and uses prepaid credits: Medium costs 0.04 credits a character. The 400-character limit and the cache (no paying twice for the same sentence) still apply.
- Before real customers: read Abena's privacy page and commercial terms, and ask where text is processed (GO-LIVE.md).
- Not built from Abena's app:
  - the "Abena" wake word, hands-free use and the offline voice need a native Android app;
  - airtime, data and bills wait on Hubtel;
  - networks don't share airtime balance.
- Checks: new tests for Abena's request and errors, the voice order, the status, and the app's English fallback.

## 19 Dec 2026: no false promises, no test money, and sending through MTN's own menu (done)

- **MTN test money is off the live site.** MTN's sandbox only runs with `VF_MTN_SANDBOX=1` (local checks only). Before launch, real mode now starts with no payment partner at all.
- **Sending without a partner, through the person's own MTN menu.** Say or type "Send 20 cedis to 024 123 4567 for food". The chat shows the number (with Copy), the amount, the reference and MTN's steps, plus a button that opens the phone's dialer at `*170#`. The person presses call, follows MTN's prompts and types their PIN on MTN's screen. The app moves no money and never sees the PIN.
- **MTN's other menus:**
  - "Check my airtime" opens `*124#`; buying data opens `*138#`; "Mashup" opens `*567#`;
  - a MoMo balance, bills and airtime purchases open `*170#`.
- **Sources:** mtn.com.gh confirms `*170#` for MoMo. The send steps come from MTN's help centre article on sending to another MoMo user (its site has a bot check, so it was read through search results). `*124#`, `*138#` and `*567#` came from the product owner and aren't listed on mtn.com.gh.
- **Not supported:** Telecel Cash and AT Money, because no official menu steps were found. Their screens say so.
- **Limits:**
  - a web page can't dial by itself or drive the menu, so a tap and "call" are needed;
  - some iPhones won't open codes with * and # from a page, so the card says to dial the code;
  - payments made in MTN's menu don't appear in Activity.
- **Promises removed from real mode:**
  - "demo" wording on the privacy and last onboarding steps;
  - the sample-contacts permission (and contact matching on the web);
  - the agent mode option;
  - "pay a bill, get cash" in Simple mode;
  - "send money to any mobile money number";
  - "Add an account" with no provider to add, now an honest note;
  - the out-of-date read-aloud description;
  - the spending chip, replaced by "Check my airtime".
- **Checks:** 1,330 unit tests; 27 browser tests. The real-mode test sees the `*170#` and `*124#` links, and the `*170#` card with the number, amount and reference.

## 19 Dec 2026 (later): talk hands-free, a voice that reads properly, MTN's menu opens by itself (done)

- **Hands-free talking (PRD voice-first):** the mic in the bottom bar starts a conversation. After each spoken reply the app listens again by itself, like talking to a person. It ends when the person:
  - says "stop", "bye" or "thank you" (or "gyae", "meda wo ase");
  - types or taps a suggestion;
  - isn't heard;
  - has to tap something (MTN's menu).
  A "Talking" bar with End shows while it's on.
- **Replies read properly aloud:**
  - codes as "star 1 7 0 hash", not "asterisk… number sign";
  - phone numbers digit by digit in their three groups, not "four hundred";
  - no quotation marks.
  The app now knows when a sentence has finished, from the phone voice or Abena's and Khaya's clips, with a time limit for phones that never say.
- **MTN's menu opens by itself on Android** right after a tap or Enter: the dialer opens at the code, and when sending the number is copied first so it can be pasted when MTN asks. Chrome only opens the dialer from a tap or key press. After a spoken request, the big button needs one tap, and the conversation stops there.
- **On a computer** the card says the dialer only opens on a phone. The earlier report that "it doesn't open" was most likely from a laptop, which has no dialer.
- **What a website can't do, whatever the code:** press call, or choose MTN's menu options and type into them. A native Android app could (it needs phone permissions and an accessibility service, as in the Team Nexus video).
- **Voice quality:** natural Ghanaian voices need Abena AI's key (built 18 Dec, off until `ABENA_API_KEY` is set). Without it the phone's own voice is used.
- **Checks:** 1,335 unit tests, 30 browser tests. New browser tests use a stand-in microphone and voice: the app listens again after a reply, stops at MTN's menu and on "stop", reads codes without symbols, shows the computer note, and opens `*124#` by itself on an Android phone. Checked by hand on an emulated Android phone: the number is copied and the dialer request `tel:*170%23` is sent.

## 19 Dec 2026 (evening): the Android app dials and fills in MTN's menu by itself (built, needs a real-phone check)

- **Voice Finance for Android** (`android/`, owner's choice): the same app, plus what a website can't do. Details, install steps and safety rules: `android/README.md`.
  - "Check my airtime": the phone sends `*124#` in the background. MTN's answer shows in the app and is read aloud. No dialer, no tap.
  - Sending and MoMo balance: the phone opens `*170#` and an accessibility service goes through the menu by its words (Transfer Money → MoMo User → number → amount → reference; My Wallet → Check Balance). It **stops at the PIN**: the person types it, and the app never reads, types or keeps it. Anything unknown makes it stop and hand over.
  - The phone's own speech recognition and voices (the WebView has neither), behind the same Web Speech code the site uses.
  - Inside the app, replies don't say "tap"; the MTN card shows what the phone is doing and what MTN says (for example the recipient's registered name at the PIN screen).
- **Download:** `/download/voice-finance.apk` on the site (32 KB). On Android browsers, the MTN card offers it. It's sideloaded for the pilot: Google restricts accessibility services on the Play Store.
- **Not verified on a real phone yet:** there is no phone here. MTN's exact menu words are from the menu as known today; the app stops rather than guess if they differ. First real test: a small send on an MTN line.
- Arkesel SMS rechecked against Arkesel's current spec (no change needed). A free sandbox test send was added: `npm run sms:check -- --test-send 024XXXXXXX`.
- **Checks:** 1,348 unit tests, 5 Android tests (menu logic), 31 browser tests. The new browser test uses a stand-in phone: asked by voice, it dials `*124#` itself and reads MTN's answer aloud.

## 20 Dec 2026 (later): one signing key for the Android app (done)

- Builds are now signed with one pilot key, so updates install over the old app. Before this, each build machine used its own debug key, which forced an uninstall every time.
- The key is never in git. A build reads it from `VF_SIGNING_KEYSTORE_B64` and `VF_SIGNING_PASSWORD`. Only the public fingerprint is committed (`android/pilot-cert.sha256`). `npm run android:build` refuses to publish an APK signed with any other key.
- Version 0.3.1 is the first build with this key. Phones need to uninstall the old app one last time.
- Done 22 Dec: the owner saved both values in the cloud environment's settings. The hand-off files were deleted.

## 20 Dec 2026: MTN flow registry (Batch 1) and the bilingual voice layer (built; waiting for a real phone)

Asked for: a modular flow registry for MTN MoMo (Batch 1: parser, flows 1–4, blocked list, error classifier), then Batch 2 after real-phone logs; and a bilingual English/Twi voice layer (normalizer, prompt player, prompt key map, server contract), with the microphone off at the PIN.

- **Flows (Kotlin, `android/…/flow/`)**: menus parsed into (index, label) and chosen by words, with pages followed (up to 5). Flows: send to an MTN MoMo user, to another network (Telecel/AT/GhanaPay, from the contact's saved network, never the number's prefix), to a bank account (picked across pages or typed when MTN asks to search), and MoMoPay (merchant ID as digits). Change/Reset PIN, Upgrade Profile and Link Bank are refused before dialling and never chosen on a screen; one-time codes and a final Confirm screen are left to the person.
- **Errors**: limits (daily, monthly, wallet, recipient KYC), insufficient funds, invalid merchant/account, unregistered wallet, connection/MMI, timeout, busy, cancelled. Reported, never retried. A break after the amount (or an unclear answer) means "check My Approvals", and the same payment is held for 15 minutes. Every attempt has its own clientTxnId.
- **The PIN screen**: name, amount, fee, tax and total read from MTN's printed text only (no fee table; E-Levy figures are not assumed).
- The app's own sends now use the registry; the older menu-words engine still does the balance check. The existing PIN check runs first on every screen and was not changed (it was also made stronger in 08a3ebf by another session, which this builds on).
- **Voice layer (`android/…/voice/`)**: language choice kept on the phone (English/Twi; both understand mixed speech); `TwiNormalizer` (currency, verbs, yes/no, number words: unreviewed drafts) → canonical English → `TransferIntent`; prompt key map in both languages with digits read one by one and MTN's live name at the PIN; a player that uses recordings when added (none yet: they need a Twi speaker), else the server's Twi voice, else the phone's voice. Twi speech goes through our server; the contract is in `docs/ANDROID-VOICE-PROXY.md`. No translation endpoint: names aren't translated, and Khaya's translate documentation hasn't been read.
- **Microphone off at the PIN**: the phone's recogniser is stopped, new listening refused, and the page's microphone request denied while MTN waits for the PIN.
- **Not yet wired**: the Kotlin voice layer is a library for the native side. The app's conversation still runs in the web page, which already handles Twi through the same server. Nothing has been checked on a real MTN line yet.
- Tests: Android 41 (flows, pages, blocked list, errors, the lock, Twi normalizer, digit reading, prompts).
- Waiting for: real-phone Logcat from the four flows (`android/README.md`, "Batch 1 flows"); then Batch 2.

## 19 Dec 2026 (late night): the app goes through MTN's menu live, like a person beside you (done)

Asked for: "It needs to be typing itself… following the prompt… live with our voice assistant whilst it does the sending" (copying the pattern in the Nexus video: confirm card, a live status line while the menu runs, the PIN summary read aloud, the result).

- **Confirm before dialling** (website and app): a send through MTN's menu now shows "Please confirm" with the number to type, the amount and the reference, and says "Say yes or no. I'll stop at the PIN for you." Yes (said, typed or tapped) starts it; no says "Cancelled. Nothing was sent."; an unclear short answer asks again; a new sentence is a new request.
- **Android: a live card over MTN's screens** (an accessibility overlay, no extra permission): "Going through MTN's menu…" and a tick per step as the app types each answer. At the PIN screen it shows and reads MTN's own summary (with the PIN question taken out), then "If that's right, enter your PIN. If not, press Cancel. I never see or type your PIN." Then MTN's answer, shown and read, and the card closes. The card never takes the keyboard, and the app still never reads what is typed in a box.
- **`*124#` fallback**: on phones that can't ask it in the background, the app opens it and reads MTN's screen instead.
- The card's words come from the page in the person's language (English and Twi drafts); the phone speaks English only, and not the answer when "Hide balances" is on.
- Tests: Android 7 (2 new: what each reply was; the PIN screen read without the PIN question); unit 1,350; browser 33 (new: inside the app, a spoken send is confirmed, then *170# is filled in up to the PIN with the card's words; the website send test now goes through Cancel and yes).
- Still to do by a person: install the new APK on a real phone with an MTN line, turn on menu filling, and send a small amount once to check MTN's wording on that phone.

## 19 Dec 2026 (night): voice mode (done)

- **Voice mode** (the approved design): a "Voice mode" switch in the chat header opens a full-screen talking view.
  - One orb whose look follows the state: listening, thinking, speaking, or paused (tap to talk). In the Android app it swells with the microphone level.
  - Live captions: what you're saying, then the reply, with words lighting up as they're spoken.
  - Mute, End and Type controls. A line about what the phone is doing with MTN's menu.
  - "See details" opens the card when something needs a tap or a look.
  - The switch is remembered: on means the app opens straight into voice mode, waiting for a tap.
- MTN's site confirms `*170#` → option 6 "My Wallet" (its limits page), the path the Android app follows for the balance. MTN publishes no other menu screens.
- The app doesn't guess the receiver's network from the number (PRD §10: numbers move between networks). For a non-MTN number, MTN's own screen says so; the Android app stops there and the person carries on.
- **Checks:** 1,348 unit tests, 32 browser tests (new: voice mode opens, listens hands-free, shows captions, pauses at MTN's menu with "See details", End closes it, and it stays on after a reload).

## Open decisions (not settled in code)
Still open:
- 4, the native Twi reviewer;
- 10, the product name. "Voice Finance" stays a working name until the co-builders choose;
  the checklist is in DECISIONS-NEEDED #10.

Decided but waiting on outside steps:
- testing AI providers before launch (decision 5: free rules for the pilot, with redaction ready);
- the partner's sandbox credentials (Hubtel);
- the Accra hosting contract;
- the lawyer's review;
- pricing interviews after the pilot (decision 11: free during the pilot while counting use).

Each one, with options and what it unlocks: `docs/DECISIONS-NEEDED.md`.

## Order we follow from here
Finish Phase 1A first, then Phase 1B, then the remaining 2A and 3A items, then
Phase 4, admin portal, Phase 5. One step at a time.

## 22 Dec 2026: Test log on the phone (version 0.3.3)

- A tester with no computer can now share what the USSD engine did. Long-press the app icon, then **Test log**, then **Share** (or Copy).
- It keeps the same lines as `adb logcat -s VF-USSD`, plus why a run did not start (menus off, blocked flow, bad value, same payment held, Phone permission refused). Numbers of 6+ digits are cut to their last 3. Never a PIN or the PIN screen's text. Debug builds only (the pilot download is one).
- **Checks:** 48 Android tests (4 new), signed with the pilot key. Not yet tried on a real phone.
- Waiting for: the owner's shared logs from the four Batch 1 flows; then Batch 2 (bills, loans, the other MTN menus).

## 22 Dec 2026: sign-in code fills itself in (web)

- The sign-in SMS now ends with the standard line `@<site> #123456` (from `PUBLIC_URL`). Chrome on Android offers to fill the code with one tap; iPhones suggest it above the keyboard, and only on this site. Still one SMS (under 160 characters), so no extra cost.
- This is only our own sign-in code. Bank and MoMo one-time codes are never read, filled or stored.
- Android app (0.3.4): Google's SMS consent screen. Android asks "Allow Voice Finance to read this message?"; on Allow the code fills in. Only an SMS ending with our site's line counts. No SMS permission. Phones without Google Play services type the code.
- **Checks:** 1,467 unit tests; 34 browser tests (one chat test, unrelated to this change, timed out once under the full run and passed on its own three times).
- 0.3.4 grows the download to about 2 MB (Google's library). Checks: 52 Android tests (4 new), the page shim tested in Chromium. Works only once real SMS sending is on (today the code shows on screen, because no SMS service is set on the server).

## 22 Dec 2026: own SMS phone (repository vf-sms-gateway)

- New repository `hwbutias/vf-sms-gateway`: an Android app that turns a spare phone with a SIM into the server's SMS sender. Sign-in codes go out from that SIM; no SMS service or sender ID needed.
- Server: `src/server/sms-gateway.ts`. Sign-in queues the text (`sms_gateway_outbox`, migration 34) and waits up to 30 seconds for the phone to say "sent". The phone collects texts every 4 seconds (`GET /api/gateway/sms/next`) and reports each result (`POST /api/gateway/sms/result`), with its pairing key `VF_SMS_GATEWAY_TOKEN` (at least 32 characters). A text is never handed out twice; the code is wiped once done. These routes skip the site password (own key). Hubtel or Arkesel SMS still take priority when set.
- The phone refuses anything but Voice Finance texts to Ghana mobiles, at most 20 a minute and 200 a day; it never reads SMS, and its log masks numbers.
- Side effect: checking in every few seconds keeps the free test server awake, so it stops losing sign-ins to sleep.
- The download is at `/download/vf-sms-gateway.apk` (behind the site password), signed with the pilot key.
- **Checks:** 9 new server tests (including a real-mode sign-in texted through the phone), 1,478 unit tests in all; 6 phone-app tests.
- **Off until the owner says so:** turning it on sends real SMS from the owner's SIM (their credit). It needs `VF_SMS_GATEWAY_TOKEN` set on Render and the same key typed into the phone.

- **On (22 Dec):** the owner paired a phone; sign-in codes now arrive by SMS. Gateway 1.0.1 opens the app's settings page when Android blocks the SMS permission for an app installed from a website ("restricted setting"). Codes show the SIM's number: the owner chose a separate SIM; a custom sender name needs a paid SMS company.

## 22 Dec 2026: keep data on the free server (off-site copy)

- The free Render plan has no lasting disk, so every restart or redeploy wiped the database (sign-ins, activity, rules). The owner wants to stay free.
- New `src/db/offsite.ts`: an encrypted copy of the database (the same AES-256-GCM `.vfbak` as the daily backups, key `VF_BACKUP_KEY`) kept as a file on one release of a **private** GitHub repository of the owner's. GitHub never sees readable data or the key; release files are replaced, not committed, so the repository doesn't grow. The newest 3 copies stay; a new copy is uploaded before old ones are removed.
- At start, when the database file is missing, the newest copy is restored. If GitHub can't be reached or the token is wrong, the server refuses to start rather than start empty and later upload an empty database over the good copy. A public repository is refused.
- While running: a copy every 10 minutes when data changed (`VF_OFFSITE_MINUTES`), and once more on SIGTERM (Render sends it before a restart or redeploy). At most the last few minutes can be lost if the server crashes without warning.
- Settings: `VF_OFFSITE_GITHUB_REPO`, `VF_OFFSITE_GITHUB_TOKEN` (fine-grained, that one repository, Contents read and write), `VF_BACKUP_KEY`.
- Pilot measure only: launch still needs managed servers in Ghana (decision 8).
- **Checks:** 7 new tests (upload only on change, encrypted, keep 3, restore, refuse on wrong token, missing repository, public repository or wrong key); 1,488 unit tests in all.

## Twi voice fixed, and a real conversational assistant (December 2026)

- **Twi replies were silent.** Khaya's voice worked, but the clip came back labelled `audio/mp3` and was played from a `data:` link, which the page's security policy doesn't allow for media. Browsers and Android's WebView refused it ("no supported source"). Now the server names it `audio/mpeg` and the app plays it from a `blob:` link. Checked in a browser with the real Khaya key: the clips play to the end.
- **The AI now talks.** New `POST /assistant/chat` (`src/server/groq-chat.ts`, on Groq's free plan) answers anything that isn't a money action in the AI's own words: general questions, money tips, how are you. It answers in the language the person used (English, Twi or a mix), knows their first name once it's set, and gets the last few turns so follow-ups make sense. It can't move money, never asks for a PIN, numbers are hidden before the words leave the server, and it may only describe features the app really has. If Groq can't answer, the old list of what the app can do is shown.
- **Twi mixed with English now gets Twi replies** ("Mepɛ sɛ me send 20 cedis kɔma Ama").
- Groq's Twi is understandable but not perfect (it once put Accra in the north); a native speaker should review it before launch.

## Talk without opening the app (Android 0.3.8)

Voice Finance can be the phone's assistant. Hold the power button and it pops up over any app, already listening. Design: `docs/previews/assistant-popup.png` (approved). Questions are answered in the pop-up, and money requests continue in the full app. There is also a "Talk" tile in the quick settings and a "Talk" shortcut on the app icon. To set it up, go to Profile, then "Talk to me without opening the app". Details are in `android/README.md`.

## PIN privacy and protection against copies (Android 0.3.9)

- **Changed copies refuse to run:** the app checks its signature at start.
- **Our screens can't be screenshotted or recorded.**
- **Warning before the PIN step** if another app can read the screen, or the screen is being recorded or shared.
- **Public page `/real-app.html`:** official download, the PIN rule, and the signing fingerprint.

Still to do before real users: publish on Google Play (Play Protect and app-integrity checks), register the name, and use a fresh signing key.

## Scan a bill (Android 0.4.0)

- **Photo of a bill, read on the phone (free).** It becomes "Pay ECG bill 120.50 cedis for meter …".
- **Then it's checked:** a "Please confirm" card shows the biller, the number and the amount, with Cancel or Pay, before the network's Pay Bill menu opens. Typed and spoken bills get the same check now.
- **Fix:** a meter or account number next to the words "meter" or "account" is no longer mistaken for a phone number.
- **Proper names on the card:** ECG, DStv, GOtv, Ghana Water.
- **Tests:** unit tests for the bill reader; a browser test with a stand-in phone shows scan, check, Pay, then *170#.

## The glowing look (approved from docs/previews/glow-bright.png)

- **Night is the default:** deep indigo with soft mint and violet light behind the content.
- **Cards** are frosted indigo glass with a light top edge.
- **Main buttons** are mint into cyan, softly lit.
- **The balance card** is indigo into violet, with mint light in the corner.
- **The microphone** is a lit mint and indigo sphere with a halo.
- **Light mode** keeps the same look on off-white, much fainter.
- **Kept calm on purpose** (the owner said "not too bright"): the strong glow is only on the microphone, the main button and the balance card; text stays plain and readable.
- **Result:** docs/previews/glow-applied.png.

## The luxury look (approved from docs/previews/luxury.png)

- **Type:** titles and money figures in an elegant serif (Instrument Serif, self-hosted). Small labels are in spaced capitals ("GOOD MORNING", "TOTAL ACCESSIBLE BALANCE").
- **The balance card** is a premium night-indigo "black card", with a light sheen and a mint glint.
- **Colour:** quiet night-blue canvas with a fine grain and a faint mint light. Hairline cards. Polished mint buttons with deep ink text.
- **Chat:** your messages show on ivory, the assistant's on frosted glass.
- **Menu bar:** a slim bar with a dot under the screen you're on.
- **Light mode** uses warm ivory with the same type.
- **Result:** docs/previews/luxury-applied.png.

## 0.4.3: talk over the menus, contacts, no repeats

- **Talk over the menu:** the phone listens while it reads a network menu's options aloud, so you can cut in with your choice. Words it has just said are ignored as its own echo.
- **Mic over the menu:** Android mutes the mic of an app hidden behind a network's menu, which caused the "I didn't get that" loop. During a guided menu, a "Listening for your menu choice" notice now keeps the mic on. It stops when the menu ends, or after 5 minutes at most.
- **Contacts:**
  - SIM card contacts are searched too.
  - Full names match in either order ("Kofi Boateng", "Boateng Kofi").
  - "Send to Mum" first searches the names people save family under (Mummy, Mother, Maame…), and asks "who is your mum?" only if none is found.
  - "Buy airtime for Ama" finds Ama's number in contacts.
- **No repeats:** going to another screen and back to the chat never re-runs a menu (for example an airtime check), and never reads a reply aloud again.
- **Shop receipts with only a total** (supermarket, restaurant): the app says the total and asks whom to pay. It never guesses a payee.

## 0.4.4: talking over the main assistant

- **Bug fixed:** while a reply was read aloud, the app listened for you, but silence counted as a mic problem. It then said "I didn't hear anything", which cut off its own reply and stopped listening. Now silence or mumbling while it speaks is ignored, and it keeps listening until the reply ends. Your words stop the reply at once.
- **Menu choices:** more everyday wording works ("abeg enter 1", "tap internet bundles now", "go to number one").

## 0.4.5: menu voice made tougher, with a record of what happened

- Menus that some phones show on one line ("1)Airtime 2)Bundles") or without marks ("1 Airtime") are now read as options. Before, the app saw no options there and answered "I didn't get that".
- The Test log now records each listen during a menu:
  - whether the mic notice started;
  - the error code;
  - how many words were heard (never the words themselves);
  - what the app did with them.

## Link your MoMo number (Lebe-style "connect your wallet", free route)

- **The card:** on the chat home, real mode, until a network is linked. It shows the sign-in number masked ("024 ••• 1260"), suggests its network from the prefix, and asks "Is that right?". A number moved to another network keeps its old prefix, so the person always confirms, or picks another network.
- **The suggestion is for the person's own number only.** It is never used for anyone they pay.
- **After linking:** the choice is remembered on the phone. The Networks screen shows only that network's services, with "Other networks" one tap away. The chat uses that network's menus.
- **Safety:** nothing is dialled and no PIN is asked for. Money stays in the wallet, and every payment is confirmed in the app, then the PIN is typed on the network's own screen.

## Luxury pop-up, Christmas opening, update bar (23 Dec 2026)

- Power-button pop-up redesigned (docs/previews/popup-luxury-festive.png → built: popup-luxury-built.png): dark glass card with a mint-to-gold edge, an orb of light with diamond-like rainbow fire and twinkles, a light sweeping across the card and a shine travelling round its edge, a sparkle sound and a soft chord on opening (the mic waits), serif type. Listens again by itself after each answer.
- Christmas opening (20 Dec – 6 Jan): night sky, light snow, the Star of Bethlehem, "Merry Christmas · Christ is born" and Isaiah 9:6, soft bells (opening of "Joy to the World", public domain, made on the phone), a gentle shake. About 2.6 s; a tap skips it. Each time the pop-up opens (the mic waits for it), and once a day in the app/website. Still glow with reduced motion; no bells when voice replies are muted.
- "Update ready · Tap to refresh" when a newer version is live (Android keeps the app open in the background). Never reloads by itself.
- Profile > About: IntegraFlow Systems Group logo; HerSpace logo (from her site) and a Visit HerSpace link as a credit.
- Twi: no listening over the app's own Twi voice; clearly English replies use the phone's English voice.
- 0.4.6 (versionCode 19): new app icon, the pop-up's orb of light on deep navy (docs/previews/app-icon-orb.png). The Christmas opening now lasts the whole first verse of "Joy to the World" on bells (about 20 s; a tap skips it, "Tap to talk now").

## 0.4.7: wallet linking from MoMo messages (phone side) (23 Dec 2026)

- Owner approved reading MoMo transaction SMS (free wallet linking). Android: RECEIVE_SMS (new messages) and READ_SMS (last 30 days, on request), asked for only when the person turns it on in the app.
- Only MoMo senders are passed on (one allowlist in sms/MomoSms.kt: MobileMoney, Telecel Cash/T-Cash/Vodafone Cash, AT Money/AirtelTigo Money; to be checked against the owner's real messages). Any message mentioning a PIN, OTP or verification code is dropped, even from a MoMo sender. Other SMS never leave Android. Messages that arrive while the app is closed wait on the phone (at most 50) until it opens; turning it off forgets them.
- Bridge (app/src/native/bridge.ts): canReadMomoSms, momoSmsStatus, startMomoSms, stopMomoSms, onMomoSms, momoSmsHistory. Page events: momo_sms {id, sender, body, at}, momo_sms_status, momo_sms_history {id, status, messages}.
- The wallet card, parsing (labelled fields only), Activity and the on/off switch are built by the other session (web/server).
- App icon: owner's choice B (ivory V with a mint dot), from the other session.

## Pop-up: talk after switching EN | TWI; carol once a day (23 Dec 2026)

- Switching language while the pop-up listened: the old listening still held the mic, so Android refused the new one ("doesn't let me talk"), and its late "stopped" could switch the new one off. Now it waits for the old one to let go (at most 1.5 s), then listens in the new language; a late answer from the old one is ignored. e2e test with a recogniser that refuses while busy (fails without the fix).
- The Christmas opening played the whole carol (~20 s) every time the power button opened the pop-up, so the mic waited each time. Now once a day in the pop-up (its own day mark); every other time it listens at once.

## Wallet: tested end to end; "linked, waiting" state (24 Dec 2026)

- Tested inside the Android app (stand-in phone): SMS refused (the card says where to allow it), then allowed; MTN and Telecel balances side by side; a message with an OTP ignored; unlinking tells the phone to stop and deletes what was read. docs/previews/wallet-linked-two-networks.png.
- Bug found and fixed: linked with no MoMo message in the last 30 days, the card still said "Link my MoMo wallet", as if it had failed. Now: "Linked on this phone… your balance appears with your next MoMo message", with Turn off. docs/previews/wallet-linked-waiting.png.
- "This month" now updates when a MoMo message arrives (it waited for a tab change).

## Who owes who, and "did they really send it?" (24 Dec 2026)

Chosen after looking at what other money apps offer (FlowWise and Pesalytics read M-Pesa texts for budgets; Mr Wallet tracks debts and loans across cash, bank and mobile money) and at Ghana's commonest MoMo fraud (fake "I sent you money by mistake, send it back" texts and calls; advice everywhere: check your real balance, trust only the network's message with a transaction ID).

- Who owes who (src/server/debts.ts, app/src/voice/debts.ts, DebtsCard on Money): "Ama owes me 50", "I lent Kofi 100", "I owe Esi 20", "I borrowed 30 from Yaw", Twi "Ama de me ka 50" / "Mede Kofi ka 20"; "Ama paid me 20", "Ama paid me back", "I paid Kofi back 10"; "who owes me", "who do I owe", "my debts", "forget Ama's debt". A MoMo message from Ama pays down what Ama owes (or money out to Kofi, what you owe Kofi): only when exactly one open record matches the name word for word and the message is newer than the record; each message counted once. No money moves, nobody is contacted. docs/previews/debts-card.png.
- Did they really send it (src/server/money-check.ts, app/src/wallet/check.ts): "Did Kofi send me 200?", "Has Ama sent the money?", "Did I receive 50?", "Kofi says he sent me 200 by mistake". Answered only from the linked MoMo messages (60 days), with the network, time and transaction ID; no match: "No", with how to check the real balance and, for "by mistake" claims, a scam warning (don't send back; the sender can ask their network to reverse it). Pasted messages are flagged as only as true as what was pasted. docs/previews/money-check.png.

## Monthly budgets, susu, bill due days, better categories (25 Dec)

- **Categories from MoMo messages.** A MoMo payment with no reference is now sorted by who was paid: ECG, DStv, GWCL → bills; Bolt, Uber, GOIL, Shell → transport; Shoprite, Melcom → shopping; KFC → food; pharmacies and hospitals → health; schools → school fees; churches → giving (`payeeCategory`, src/server/insights.ts). A person's name stays "sent to people". Corrections still win.
- **Monthly budgets per category.** "Set a 300 budget for food", "budget 200 for transport", "limit food to 300 a month", "how is my budget?", "remove my food budget". GET/PUT/DELETE `/insights/budgets[/:category]`, using the same numbers as the spending summary. The **Monthly budgets** card on the Money tab shows a bar per category: amber from 80%, red when over ("Over by GH₵10.00 this month"). A budget only warns; it never stops a payment. (The daily/weekly/monthly *spending limits* still exist and do stop a payment.)
- **Susu.** "I pay 20 into my susu every week to Akos", "I paid my susu", "I paid 50 into the office susu", "I got my susu money, 1000", "my susu", "remove my susu". `/susu` API (src/server/susu.ts). A MoMo payment to the collector (or with "susu" in its reference, when there's only one susu) is counted by itself, once per message. Susu payments count as savings, not spending. **Susu** card on the Money tab. The app only keeps count; the money is with the group.
- **Bill due days.** "My DStv is due on the 12th" → a monthly reminder on the 11th at 9:00 ("Pay my DStv bill"); due on the 1st → the 28th before. One-off dates with a month: "remind me to pay school fees on 10 January". Fixed two leftovers in reminder wording ("Pay ECG of", "To pay my susu").
- **Off-site backup** no longer uploads the same data again when nothing actually changed (fingerprint of all tables).
- Database: one migration appended at the end (45): `category_budgets`, `susu_groups`, `susu_contributions`.
- Tests: tests/susu.test.ts, tests/payee-category.test.ts, budget tests in tests/api-insights.test.ts, reminder tests, app/src/voice/budgets-susu.test.ts, and a live browser test (new invited test number 0244001280). Previews: docs/previews/budgets-card.png, docs/previews/susu-card.png.

## 0.4.8: MoMo linking really links, two-SIM phones, Christmas tap, a shorter app (25 Dec)

- **MoMo linking failed on a real phone** ("Couldn't reach the server"). Cause: requests are limited to 16 KB and a month of MoMo messages was sent in one; the server refused it. Now sent in batches under 12 KB (`batches()`, app/src/wallet/wallet.ts), and the server accepts messages up to 2000 characters, as the phone does. Browser test with 90 real-sized messages.
- **Safety lines** like "Never share your PIN or OTP with anyone" made every message look secret and dropped. Such a sentence is now cut off on the phone (and on the server, for pasted text) before checking; a sentence with 4+ digits in a row is never cut, and a code next to the word "code" always drops the message. Tests on both sides.
- **Linking says what it found:** "Read 90 MoMo messages", or "Found N but couldn't read them: paste one", or the NAME of a sender the app doesn't know yet whose texts look like MoMo (names only, never texts), or "all about a PIN or code". "Read my messages again" and "Paste a MoMo message" buttons when nothing was found.
- **"Linking needs our payment partner"** removed. The Accounts screen now shows the real free MoMo link.
- **Two SIMs:** the app is told the signed-in number; when the phone knows its SIMs' numbers, the SIM with that number dials MoMo by itself. Otherwise it asks "Which SIM do you use for MoMo?" (labels "SIM 2 · MTN · 024 …"). The permission to see both SIMs is now asked once even when calls were allowed before (that's why a friend's phone used SIM 1). Profile → "Your MoMo line": network (one tap) and the MoMo SIM with "Change".
- **Christmas pop-up:** tapping "Tap to talk now" closed the pop-up (the tap reached the backdrop). Fixed; the test now fails without the fix.
- **Shorter app:** the Networks screen is no longer linked (Profile and chat menu); savings goals, budgets, who owes who and susu cards appear only once used (all still work by voice).
- Android 0.4.8 (versionCode 21), signed with the pilot key.
- **Download statement / receipt in the Android app** did nothing (a WebView ignores download links). The app now saves the file in the phone's Downloads folder (`saveFile` bridge, `saveTextFile()` in app/src/native/bridge.ts) and says "Saved in Downloads". The website still downloads as usual. Used for the spending statement, receipts and business records.
- **"Paste a MoMo message"** removed from the Android app's linking card ("Read my messages again" reads the phone's texts by itself); kept on the website, where it's the only way.
- **iPhone:** no App Store app (needs a Mac and a paid Apple account, and iPhones don't allow reading texts or the MoMo menu). The website installs to the Home Screen from Safari and opens full screen as "Voice Finance"; a one-time tip on iPhone Safari explains how.
- **"Your MoMo line" removed from Profile** (owner: the app should detect the SIM network itself). The Android app now lists the active SIMs for the page (`simCards()`: slot, carrier name, MCC+MNC, number when known, default calling SIM) and can set the MoMo SIM (`useSim()`); the web side maps a SIM to a network. The SIM whose number matches the sign-in number is still picked by itself; otherwise the phone asks once.
