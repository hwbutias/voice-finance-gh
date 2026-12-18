# Decisions needed

Everything left on the roadmap (`docs/PRD-PROGRESS.md`) waits on one of the decisions
below. None of them is settled in code: each place that depends on one uses a clearly
labelled stand-in, so a decision can be dropped in later without rework.

How to read each entry:
- **What the PRD says:** quoted or summarised from the PRD, the Conversational Finance PRD
  or the addendum.
- **Options:** realistic choices to look at. Options the PRDs name are marked *(PRD)*.
  Other options are only candidates to check. Nothing here has been priced or contracted,
  and no vendor's claims have been checked.
- **What it unlocks:** what can be built or switched on once it's decided.
- **What's in the app now:** the stand-in in use today.

Suggested order: decisions 1 and 2 decide whether real money can move at all, and most
of the rest depend on them. Decisions 3 and 4 decide how good the Twi experience is.
The rest can follow in any order.

---

## 1. Business model and Bank of Ghana licence: ✅ decided: our own licence

- **Decided (Dec 2026):** apply for our own licence under Act 987. The preparation pack is
  in `docs/LICENCE.md`: the Bank of Ghana's published categories, capital and fees, its
  requirements checked against the app, its regulatory sandbox, and questions for a lawyer.
- **Found on the Bank's pages:** the categories that fit a non-custodial app (PSP-Standard,
  PSP-Medium) both "connect to an Enhanced PSP". So decision 2 is still needed: it becomes
  which Enhanced PSP, bank or network we connect to.
- **Next steps, outside the code:**
  - a lawyer confirms the category;
  - choose between the regulatory sandbox first and a direct application;
  - company, governance and policy documents;
  - Data Protection Commission registration;
  - an independent penetration test.

- **What the PRD says:** start as a non-custodial platform, with customer funds staying in
  regulated institutions. The licence category "requires professional regulatory guidance
  and engagement with the Bank of Ghana".
- **Options:**
  1. Work through a licensed payment service provider (PSP) or aggregator, which holds the
     licence *(PRD)*.
  2. Sell the technology to a regulated bank or wallet, which runs it under its own licence
     *(PRD)*.
  3. Get our own licence for the chosen model *(PRD)*. This is the slowest option and needs
     legal advice first.
- **What it unlocks:** going live with real money: MTN production access, real transfers
  between networks, banks and bills.
- **What's in the app now:** MTN MoMo sandbox (test money) plus simulated providers. The
  admin portal's compliance checklist tracks Act 987, Act 843, KYC, AML/CFT and the rest.

## 2. Financial infrastructure partner: ✅ decided: Hubtel first

- **Decided (18 Dec 2026):** connect to Hubtel first. It was the only candidate whose public
  docs cover payouts to every network and to banks, bills and pre-approved wallet debits.
  Paystack and Kowri stay as fallbacks.
- **Next steps (for you):**
  - Contact Hubtel's sales team. Ask: how a PSP-Standard or PSP-Medium licensee connects
    and who carries liability; whether Direct Debit has amount and frequency limits that the
    customer sets; fees; sandbox access.
  - Open a Hubtel merchant account, then get API keys for the sandbox.
- **Next steps (for the app):** once there are sandbox keys, write a Hubtel adapter from
  Hubtel's own docs, and run it through `npm run provider:contract` before using it. Nothing
  is built from guesses about their API.

- **After decision 1 (own licence):** PSP-Standard and PSP-Medium licences "connect to an
  Enhanced PSP" (Bank of Ghana categories page, see `docs/LICENCE.md`). So this is now
  about which licensed Enhanced PSP (or bank or network) we connect to and share liability
  with. Ask candidates about that arrangement as well as the questions below.
- **What the PRD says:** "Primary Financial Infrastructure Partner (Kowri vs.
  Hubtel/Paystack). In evaluation."
- **What we found:**
  - **Kowri's** WebPOS API only collects money into our own merchant account. It can't send
    to people or pay bills for a customer (`docs/PROVIDER-CONTRACT.md`).
  - **MTN MoMo** works in the sandbox. But it only pays MTN wallets, and its pre-approval has
    no amount limit (`docs/MTN-MOMO.md`).
- **Options:**
  - Kowri's integrator (not WebPOS) API, if it covers payouts *(PRD)*.
  - Hubtel *(PRD)*.
  - Paystack *(PRD)*.
  - Direct agreements with each network (MTN, Telecel, AT) and with banks *(PRD: "Mobile
    Money provider agreements", "Bank integration agreements")*.
- **What to ask each one:** payouts to every network and to banks; a biller catalogue
  (ECG, water, school fees); debit mandates with limits; a sandbox; who holds the licence.
- **Comparison (read 18 Dec 2026):** see "Partner comparison" below.
- **What it unlocks:**
  - real cross-network sends and bills;
  - unattended automation (Phase 2B), which needs mandates with limits;
  - a real trigger for automatic rules (incoming-money notices and balances).
- **What's in the app now:** a provider contract test suite (`npm run provider:contract`) that any
  new partner's sandbox must pass before it is used.

### Partner comparison (read 18 Dec 2026)

**How this was read.** The Bank of Ghana list was read directly. Hubtel's and Paystack's
developer sites show a Cloudflare bot check to automated readers, so they could not be
opened. Their rows come from search-engine excerpts of their own docs pages (URLs below).
That is weaker evidence: confirm every row with the provider before signing.

| Question | Hubtel | Paystack | Kowri |
|---|---|---|---|
| Bank of Ghana licence | PSP Enhanced (No. 30, "Hubtel LTD") | PSP Enhanced (No. 51, "Paystack Ghana LTD") | PSP Enhanced (No. 57, "SEVN Ghana LTD", site www.kowri.app) |
| Payouts to mobile money | "Direct Send Money": any wallet on all networks | `mobile_money` recipients: MTN, Vodafone/Telecel, AirtelTigo | Its consumer app sends to MoMo; no public payout API found |
| Payouts to banks | "Send To Bank": banks on GhIPSS | `ghipss` recipients; a few banks excluded (ABSA, Ecobank, OmniBSIC, Société Générale, BoG) | Its consumer app sends to banks; no public payout API found |
| Bill payments | "Commission Services": ECG prepaid/postpaid, Ghana Water, TV, airtime, data | Nothing found | Its consumer app has bills; WebPOS API doesn't |
| Debits without a prompt each time | "Direct Debit Money": permission to debit a wallet directly. Limits and flow not found | MoMo authorisations are not reusable; cards only (direct debit listed for Nigeria) | Nothing found |
| Name and wallet checks before sending | Verification API (wallet name, bank account name, Ghana Card) | Not checked | Nothing found |
| Sandbox | Sandbox test payments mentioned | Test mode | WebPOS test keys (already used) |

**What this means for us.**
- Only Hubtel's public docs cover all three things the app needs: payouts to every network
  and to banks, bills, and pre-approved debits. Paystack has no MoMo mandates and no billers
  we could find, so unattended automation and bills would need a second partner.
- Kowri's public material is consumer-facing. Its integrator API would need a sales
  conversation before it can be compared.
- How a PSP-Standard or PSP-Medium licensee "connects to" any of them, and who carries
  liability, is not in any public doc. It's the first question for each sales team.
- Hubtel's MoMo collection fee is listed at 1.95% (up to GH₵100,000) and ECG commission at
  1.90% on its service-fees page. Paystack's Ghana pricing wasn't checked.

**Sources:**
- Bank of Ghana, List of Licensed PSPs: https://www.bog.gov.gh/supervision-regulation/registered-institutions/list-of-licensed-psps/
- Hubtel: https://developers.hubtel.com/docs ; https://explore.hubtel.com/legal/service-fees/
- Paystack: https://paystack.com/docs/transfers/creating-transfer-recipients/ ;
  https://paystack.com/docs/api/transfer-recipient/ ; https://paystack.com/docs/payments/recurring-charges/ ;
  https://paystack.com/docs/v2/gh/payments/channels/mobile-money ; https://paystack.com/docs/api/charge/
- Kowri: https://www.kowri.app/ ; `docs/PROVIDER-CONTRACT.md` (WebPOS)

### How payments move with Hubtel: ✅ decided (18 Dec 2026): collect, then pay out

Hubtel collects from the sender's wallet into our collection account (the sender approves on
their phone), and only once that is confirmed pays the recipient from our disbursement account;
a failed payout is paid back to the sender. The lawyer and Hubtel must confirm the licence and
agreement cover it. Built from Hubtel's documentation: [HUBTEL.md](HUBTEL.md).

## 3. Twi speech service: ✅ decided: Khaya AI, free plan first

- **Decided (18 Dec 2026):** use Khaya AI (GhanaNLP). Start on the free Developer plan,
  connect it, and measure it with the `eval/` kit. Move to the Standard plan when the app
  should also speak Twi aloud.
- **Next steps (for you):** sign up at app.khaya.ai on the free plan, create an API key, and
  save it through the secure form when asked (never in chat). Khaya's terms answer the
  training, storage and location questions (below); move to a paid plan before real customers.
- **Built (18 Dec 2026):** Twi speech to text through our server (`src/speech/khaya.ts`,
  `src/server/speech.ts`, `app/src/voice/server-speech.ts`), from Khaya's reference at
  docs.khaya.ai, and spoken Twi with Khaya's voice (`POST /speech/say`). On when
  `KHAYA_API_KEY` is set. Checked against the real service on the free plan.
- **What Khaya's docs and terms say (read 18 Dec 2026):**
  - Free Developer plan: 50,000 credits a month, 10 requests a minute. Speech costs 5
    credits a second, so about 2.8 hours of audio. All three APIs are on every plan.
  - **Commercial use needs a paid plan** (terms §5.1(B)); the free plan is for building and
    testing.
  - API audio is never used for training, on any plan, and is deleted within 30 days
    (terms §6.8). It may be processed in the US and EU (§6.11). Data processing terms apply
    automatically on paid plans (§6.12).
  - Our own terms must pass on Khaya's use restrictions to our users (§5.6).

- **What the PRD says:** "GhanaNLP or evaluated Twi ASR/TTS". "Benchmark English and Twi
  speech recognition, including code-switching, local pronunciation and spoken numbers."
- **Options:**
  1. GhanaNLP *(PRD)*.
  2. A large cloud speech service, if it offers Twi. This needs checking; don't assume it
     does.
  3. A model run on our own servers, which suits privacy better and could work offline on
     the device.
- **How to decide:** use the test kit in `eval/` (see `eval/README.md`). Record speakers reading
  `eval/recording-script.md`, run the clips through each service, and score the transcripts. It
  reports the word error rate and how often the request was then understood correctly.
- **Comparison (read 18 Dec 2026):** see "Twi speech comparison" below.
- **What it unlocks:** speaking in Twi (today, typing in Twi works but speech is English only)
  and the PRD's Phase 0 speech benchmark.
- **What's in the app now:** the browser's built-in speech recognition (English, free). The
  app asks for consent first because Chrome sends the audio to Google. It sits behind a
  swappable interface (`app/src/voice/speech.ts`).

### Twi speech comparison (read 18 Dec 2026)

**How this was read.** The language tables and Khaya's pricing page were read directly.
Each cloud table was checked for Twi/Akan and, as a control, for Hausa, Yoruba and
Swahili, so a missing entry is a real "not listed", not a page that failed to load.

| Option | Twi speech to text | Twi text to speech | Can a business use it? | Cost |
|---|---|---|---|---|
| **Khaya AI (GhanaNLP)** *(PRD)* | Yes (ASR; "v2" models on Standard) | Yes (Standard plan and up) | Paid API plans "for developers, companies, and organizations". Commercial terms and where audio is processed: ask | Free: 100 calls/month. Basic $14.95 (3,000 calls, no TTS). Standard $89.95 (20,000 calls, with TTS). Enterprise $749 (200,000 calls) |
| Google Cloud Speech-to-Text | Not listed (Hausa, Yoruba, Swahili are) | Google's TTS voice list didn't load, so it's unchecked | Yes | n/a |
| Azure AI Speech | Not listed (Hausa, Yoruba, Swahili are) | n/a | Yes | n/a |
| AWS Transcribe | Not listed (Hausa, Swahili are) | n/a | Yes | n/a |
| Meta MMS (open models, run ourselves) | Yes (`aka` in mms-1b-all) | Yes (mms-tts-aka) | **No:** both are CC-BY-NC 4.0, non-commercial only | Our own servers |

**What this means for us.**
- Khaya is the only option found that offers Twi in both directions and allows paid
  business use. Speaking back in Twi needs the Standard plan.
- The big cloud services don't list Twi for speech recognition. That also means the
  browser's built-in recognition (which uses Google) won't do Twi.
- Meta's open models handle Twi but can't be used in a commercial product. A model of our
  own would mean collecting and licensing Twi recordings: a later project, not a start.
- Before signing with Khaya, ask: commercial-use terms, whether audio is stored or used for
  training, where it's processed (Data Protection Act), and accuracy on numbers and
  English–Twi code-switching. Then run the `eval/` kit on the free plan to measure it.
- Khaya's pricing page also says "50,000 credits each month" for the free plan in its FAQ,
  which conflicts with "100 calls" on the plan card. Ask which is right.

**Sources:**
- Khaya AI pricing: https://www.khaya.ai/pricing (API docs at developer.khaya.ai, not yet read)
- Google: https://docs.cloud.google.com/speech-to-text/docs/speech-to-text-supported-languages
- Azure: https://learn.microsoft.com/en-us/azure/ai-services/speech-service/language-support?tabs=stt
- AWS: https://docs.aws.amazon.com/transcribe/latest/dg/supported-languages.html
- Meta MMS: https://huggingface.co/facebook/mms-1b-all ; https://huggingface.co/facebook/mms-tts-aka

## 4. Native Twi reviewer (open: who does it)

**The requirement (from the original PRDs, quoted):**

- "Native speakers must validate terminology, pronunciation and translations. Financial detail
  accuracy takes priority over conversational fluency. Low-confidence amounts, numbers and
  recipients must be repeated or confirmed." (main PRD, §11 English and Twi Language System,
  LANG-001)
- "Validate with native speakers and test critical amounts, account numbers and recipient names
  separately. Ask for repetition when uncertain." (Conversational Finance PRD, LANG)
- "Benchmark English and Twi speech recognition, including code-switching, local pronunciation
  and spoken numbers." (main PRD, §8.1) "Twi and English performance should be measured
  separately." (main PRD, success measures)
- Risks: "Inaccurate Twi recognition | Native-speaker testing and financial language datasets";
  "Twi accuracy → native-speaker testing".
- Acceptance: "Languages | English and Twi pass acceptance testing"; targets "Voice intent
  recognition | At least 95% on supported benchmark commands" and "Critical financial detail
  accuracy | 100% validated before submission"; Phase 1B gate "Voice accuracy validation";
  "Additional languages | After English and Twi validation."

The PRDs require native-speaker validation; they don't say who, how many, or how they are paid.
That is this decision.

**What the reviewer is asked to do** (each part maps to a requirement above):

| Work | Ready in the repository | Requirement |
|---|---|---|
| Check and correct every Twi text the app shows: 1,434 rows, safety and payment wording first | `docs/twi-review/twi-review.csv`, instructions in `docs/twi-review/README.md` | terminology, translations, localised errors/onboarding/summaries (LANG-08) |
| Check the Twi words and sentences the app listens for, and add the ways people really say them: 74 rows | `docs/twi-review/twi-listening.csv` | local financial terms (LANG-06), mixed-language amounts (LANG-07), code-switching (LANG-04) |
| Record the test sentences, so Twi speech can be measured on its own | `eval/recording-script.md`, then `npm run eval:understanding` | benchmark Twi speech separately; 95% intent target |
| Listen to the Twi voice replies (Khaya) and say where pronunciation is wrong | the app with `KHAYA_API_KEY` set | "validate … pronunciation" (LANG-03) |

Amounts, account numbers and names are checked separately by the app (it confirms them every
time and asks again when unsure); the reviewer's sentences feed the tests for those.

**How answers come back:** the reviewer returns the CSV files (UTF-8); `npm run twi:check` and
`npm run twi:listening-check` report what can be applied, what needs a second look, and the
reviewer's questions, before anything is saved (`--write`). Every change is tested before release.

**What the reviewer gets:** the two sheets and the recording script. They hold app text and test
sentences only, never customer data, so no customer data leaves the team.

**Done when** (from the acceptance criteria): every shown row is `OK` or `Changed` (none
unreviewed, no open `Question`); the listening sheet is reviewed and the understanding score is
measured on the reviewed and recorded sentences, Twi separately from English, against the 95%
target; and the reviewer has listened to the voice replies. Until then, Twi stays marked as a
draft.

**Options for who** (unchanged): a paid professional translator; a university linguistics
department; trusted native speakers among the co-builders or pilot users. The PRD's
"financial language datasets" suggests more than one speaker for the listening sentences.

**OWNER ACTION:** choose who (and how many), the budget and the date. Nothing else blocks it.

## 5. Production AI provider (understanding requests): ✅ decided (18 Dec 2026): free rules for the pilot, AI tested before launch

- **Decided:** option A below for the pilot, aiming for B before launch. The pilot keeps the free
  keyword rules: no credits are used and no data leaves Ghana. Before launch, score C, D and E on
  the test kit, with the Twi reviewer's sentences and on a small budget you approve. Then use the
  winner only for requests the rules can't understand. Redaction (below) is already in place for
  whichever AI is chosen.
- **Built:**
  - The rules now understand the 7 test-kit requests they got wrong: "cancel that", wrong
    transfers, Twi number words next to "cedis" ("cedis ɔha" = 100; unreviewed), "ma me" for
    airtime, "soma" and "tua". The test kit's score went from 83% to 100%.
  - Those same cases were used to make the fixes, so the number overstates new wording. Other
    wording is in `tests/demo-interpreter.test.ts`.
  - "Cancel that" stops what's being prepared.
  - "I sent money to the wrong number" now explains that only the network or bank can try to
    recover it, says to call them with the reference from Activity, and opens Safety to report
    it. Before, the app replied that it only does transfers.

- **What the PRD says:** "evaluated OpenAI or equivalent intent model". "Redact sensitive data
  before any external AI call."
- **How to decide:** score each candidate with the same test kit (`npm run eval:understanding`).
  Before the fixes below, the keyword rules got 83% fully correct (English 92%, Twi 70%, mixed 67%;
  `eval/baseline-keyword-rules.md`). Also compare cost per request, where the data is processed,
  and whether it is used for training.
- **Either way:** the AI only proposes a draft. The app's own rules check it, and the customer
  confirms and approves it on the provider's prompt.
- **What's in the app now:** keyword rules. No API credits are used. Claude is wired in but stays
  off unless a key is set (none is).

### Done now, for any provider: redaction (18 Dec 2026)

Before this, the Claude connection sent the customer's words as typed. Now `src/server/redact.ts`:
- swaps phone numbers (written with or without spaces, dashes or +233), account numbers and
  meter or customer references (7+ digits) for stand-ins such as `[NUMBER_1]`;
- puts the real numbers back into the draft when the answer returns;
- keeps amounts and names, which the AI needs.

It wraps every AI interpreter, so a future provider gets it too. Tests:
`tests/redact.test.ts`, `tests/assistant.test.ts`.

### What we found (December 2026)

- **Where data goes.** Today our customer database must stay in Ghana (CISD, decision 8), but
  every big AI service runs outside Ghana:
  - *Anthropic API:* processing is outside Africa.
  - *Claude on AWS Bedrock in Cape Town (af-south-1):* "global cross-Region inference" only.
    Requests start in Cape Town but are routed to other regions
    ([AWS blog](https://aws.amazon.com/blogs/machine-learning/scale-ai-in-south-africa-using-amazon-bedrock-global-cross-region-inference-with-anthropic-claude-4-5-models),
    [Claude on Bedrock](https://platform.claude.com/docs/build-with-claude/claude-in-amazon-bedrock)).
  - *Azure OpenAI:* has a South Africa North region, but which models run there, and where
    "inferencing" happens, depends on the deployment type
    ([Microsoft](https://learn.microsoft.com/en-us/azure/foundry/foundry-models/concepts/models-sold-directly-by-azure-region-availability)).
    South Africa is listed at a 30% premium over Global deployments
    ([Microsoft](https://techcommunity.microsoft.com/blog/azure-ai-foundry-blog/microsoft-foundry-model-deployment-pricing-update/4535385)).
  - *OpenAI's own data residency:* lists US and EU
    ([OpenAI](https://developers.openai.com/api/docs/guides/data-residency)).

  Any of these is a cross-border transfer for the lawyer to approve, as with Khaya (decision 3),
  even with redaction.
- **Twi quality is unproven everywhere.** In one study, every system did worse on Twi questions
  than English ones (13–33 points lower), and a small open Twi-tuned model beat Google's and
  OpenAI's embedding models on Twi retrieval
  ([MargEmbed-Akan](https://arxiv.org/html/2611.32630v1)). We found no published head-to-head of
  chat models on Twi requests like ours, so our own test kit, with a native speaker's sentences,
  has to decide.
- **Cost is small per request.** The prompt is about 1,500 tokens in and 200 out. At Anthropic's
  listed prices, that is roughly US$0.0003 a request on Claude Haiku 5.5 ($0.10 / $0.50 per
  million tokens) and roughly US$0.01 on Claude Opus 5.5 ($4 / $20), the model wired in now.
  Other providers were not priced.

### Options

| | Data leaves Ghana? | Twi today | Cost | Notes |
|---|---|---|---|---|
| **A. Keyword rules only, improved** | No | 70% fully correct (10 cases) | Free | Fix the cases the test kit shows failing; works offline |
| **B. Rules first, AI only when unclear** | Only unclear requests (redacted) | Rules plus AI for the rest | Small: few calls | Least data and cost; needs a provider from C–E |
| **C. Claude (Anthropic or Bedrock)** | Yes (US, or routed from Cape Town) | Untested | ~$0.0003–0.01 a request | Already wired; would use the key holder's credits |
| **D. OpenAI / Azure OpenAI** *(PRD)* | Yes (South Africa possible for some models) | Untested | Not priced | Would need a new connector |
| **E. Open model on our Accra server** | No | Untested | A GPU server | Best for the CISD; most work to run |

**Recommendation: A now, then B after the pilot.** For the pilot, improve the free rules with the
test-kit failures, so no credits are spent and no data leaves Ghana. Before launch, score C, D
and E on the test kit with the Twi reviewer's sentences, on a small budget you approve. Then use
the winner only for requests the rules can't understand.

## 6. Sign-in and SMS provider: ✅ decided: Arkesel (changed from Hubtel SMS, 18 Dec 2026)

- **Changed (18 Dec 2026, later the same day):** Arkesel sends the sign-in codes. Built from
  Arkesel's own API spec (`src/provider/arkesel.ts`, `tests/arkesel.test.ts`); used when
  `ARKESEL_API_KEY` and `ARKESEL_SENDER` are set and Hubtel SMS isn't. **Not live yet:** sign up
  at arkesel.com, register a sender ID (at most 11 characters; about 2 weeks), then add both
  values in Render → Environment and Save and deploy. Until then the code shows on screen.
  The rest of this entry is the earlier Hubtel plan, kept for reference.
- **Earlier decision (18 Dec 2026):** send sign-in codes (and later SMS alerts) through Hubtel, the same
  company as our payment partner (decision 2). We keep making, hashing and locking out codes
  ourselves; Hubtel only delivers the text.
- **What's known so far (search excerpts of Hubtel's docs, not read directly):** the SMS page is
  developers.hubtel.com/docs/api-documentation/notification-apis/sms; sending is
  `POST https://sms.hubtel.com/v1/messages/send` with Basic Auth (a `GET` form puts the client
  secret in the URL: we won't use it); credentials come from a Hubtel Retail Systems Engineer.
- **Next steps (for you):**
  - In the same Hubtel conversation as decision 2, ask for SMS API credentials (client ID and
    secret) and register a sender ID (MTN blocks unregistered ones; about 2 weeks).
  - Send me Hubtel's SMS API page (a PDF or "print to PDF" of the page above): their site
    blocks automated readers, and the app is built only from their own documentation.
  - Save the credentials through the secure form when asked (never in chat).
- **Next steps (for the app):** a Hubtel SMS sender behind the sign-in code flow, tested with a
  stand-in, then with your credentials; codes stay on screen (labelled demo) until then.

- **What the PRD says:** authentication is required (AUTH-001). No provider is named.
- **Options:** an SMS gateway that serves Ghana numbers, a hosted sign-in service with phone
  codes, or a partner's own sign-in (from decision 2). Ghana Card checks (KYC) may come with
  the partner.
- **What it unlocks:** real sign-in codes by SMS, and SMS alerts.
- **What's in the app now:** codes shown on screen, labelled "demo". Codes and sessions are
  stored only as hashes, with lockouts already in place.
- **Why it matters more now:** the Bank of Ghana asks licensees for at least two-factor
  sign-in (`docs/LICENCE.md`).

### SMS comparison (read 18 Dec 2026)

**How this was read.** Arkesel's and Twilio's own pages were read directly. Hubtel's
developer site blocks automated readers, and mNotify's site shows no prices, so their rows
come from search results and other companies' comparisons: confirm with them.

| | Arkesel | Hubtel | mNotify | Twilio |
|---|---|---|---|---|
| Price per SMS in Ghana | GH₵0.022–0.031 (bundles); OTP product GH₵0.035 | about GH₵0.033 (a comparison, not Hubtel) | about GH₵0.027–0.035 (directories) | US$0.3741 (about 10× the others) |
| Sign-in codes | OTP product (SMS or USSD), or send our own code by SMS | SMS API (not read) | SMS API (not read) | Verify product, or SMS |
| Delivery reports | Yes, webhooks | Not checked | Not checked | Yes |
| Trying it out | Free sign-up, free test credits, no card | Merchant account | Not checked | Trial credit |
| Sender ID | Registered in the dashboard | Registered with them | Registered with them | Pre-registered, 2–3 weeks |
| Other | Simple API (`api-key` header) | Same company as our payment partner | ISO 27001, Data Protection Commission registered | Global, priced in dollars |

**Rules every provider must follow:** MTN blocks unregistered sender IDs since 8 July 2026
(Twilio's Ghana guidelines), so register a sender ID (e.g. the product name) early; it takes
about 2 weeks. Promotional content can't be registered on a sender ID.

**What this means for us.** We already make, hash and lock out codes ourselves, so we only
need a cheap, reliable "send this text" service. Sending our own code by plain SMS keeps our
lockouts and audit, and costs about GH₵0.03 per sign-in.

**Sources:** https://arkesel.com/pricing/ ; https://arkesel.com/developer-api/sms-api/ ;
https://www.twilio.com/en-us/sms/pricing/gh ; https://www.twilio.com/en-us/guidelines/gh/sms ;
https://www.mnotify.com/ ; Hubtel: search results only.

## 7. Push notifications: ✅ decided: web push (built)

- **Decided (Dec 2026):** standard web push, which needs no outside account. Built: subscriptions,
  encrypted sending, the service worker and the switch on the Notifications screen. Firebase can
  be added later for a native app. Still to check: delivery to a real phone, once the app runs on
  https. Keys: set `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` in production; without them, the
  server makes a pair and keeps it in its database.

- **What the PRD says:** "Firebase Cloud Messaging".
- **Options:** Firebase Cloud Messaging *(PRD)*. Or, while the app is a web app, standard
  web push.
- **What it unlocks:** alerts when the app is closed, such as "Approve a transfer" and
  "Payment received".
- **What's in the app now:** in-app notices, plus browser alerts while a tab is open.

## 8. Cloud provider: ✅ decided (18 Dec 2026): managed servers in Ghana; Render for testing

- **Decision (18 Dec 2026):** production runs on **managed servers rented from a provider in a
  Tier III Accra data centre** (option A below), with backups and disaster recovery at a second
  site in Ghana. Render stays for testing with test money only. Next for you: ask 2–3
  providers (e.g. Hodi, Web4Africa, ConnectGH, NITA) the questions listed below and send their
  answers; the lawyer confirms how the CISD applies, and Bank of Ghana approval is sought
  where the directive asks for it.
- **Built for it:** encrypted nightly backups with our own key (`src/db/backup.ts`, `npm run
  backup` / `backup:check` / `backup:restore` / `backup:key`), a Backups card in Admin → System
  health, and the step-by-step server guide `docs/DEPLOY-GHANA.md` (TLS 1.3, service,
  off-site copies at a second Ghana site, weekly restore drill, yearly full restore).

- **Decided (Dec 2026), for testing only:** Render, to try the prototype on real phones over
  https. Built: `npm run build:site` / `npm start` (`src/server/site.ts`): one server for the
  app and the API, behind a shared password (`SITE_PASSWORD`) and the phone sign-in. Still
  test money and simulated providers; it can be deleted at any time. The production host
  below is still open.
- **Now (18 Dec 2026, later):** the Render site runs the **real app before launch**
  (`VF_MODE=live`, `VF_PRELAUNCH=1`): no sample data, MTN MoMo sandbox as the payment service
  (labelled "test money until launch"), behind `SITE_PASSWORD`. The free disk is wiped on each
  restart or deploy, so sign-ups don't last; a paid disk or the Accra server fixes that.
  The two paragraphs below describe the earlier suspended demo.
- **Real only (decided 18 Dec 2026):** no public demo. The one public site is the real one, on
  the owner's own domain on the Accra server, live once Hubtel's keys arrive (`docs/GO-LIVE.md`,
  "Your domain"). The Render demo below is **suspended** (nothing deleted, auto-deploy off; it
  can be resumed in Render's dashboard). Demo mode stays in the code for tests only.
- **Was deployed (now suspended):** https://voice-finance-test.onrender.com (Render free plan, Frankfurt, the
  region nearest Ghana; it redeploys on each push to this branch). The site password is in
  the Render dashboard under the service's Environment settings (`SITE_PASSWORD`). The free
  plan sleeps after a while without visits (the first visit after takes a minute) and keeps
  no files, so the test database starts fresh after each sleep or deploy.
  MTN's sandbox is connected on it (test money only); the other providers are simulated.

- **What the PRD says:** "AWS, Google Cloud or equivalent". Production cloud provider: "Not
  selected."
- **Options:** AWS *(PRD)*, Google Cloud *(PRD)*, or another host with a region near Ghana
  and good data-protection terms.
- **Worth checking:** where data must be stored under Act 843, latency from Ghana, and
  backups.
- **What it unlocks:** a real deployment, monitoring and backups (PRD launch checks).

### Production hosting: what the rules say (read 18 Dec 2026)

**Bank of Ghana Cyber and Information Security Directive (CISD), March 2026.** It applies to
institutions licensed under the Payment Systems and Services Act, 2019 (Act 987), which is us
under decision 1 (s.2(d)). Read from the directive itself:

- Moving to the cloud needs **Bank of Ghana approval** (s.82(5)), board approval and a cloud
  policy that covers data sovereignty (s.82(1)–(2)).
- Data at rest at a cloud provider is encrypted, and **the encryption keys stay with us**, not
  the provider (s.83(8)–(9), s.88(6)); data in transit uses TLS 1.3 or higher (s.88(5)).
- The contract must allow audits by us and Bank of Ghana, an exit with all data moved and
  deleted with a certificate (s.84); outsourced security data "must remain within jurisdictions
  approved by the Bank of Ghana" (s.57(5)(d)); cross-border transfers need approval (Annexure F).
- The Governor's launch speech (March 2026) is plainer: "the physical location of databases
  containing personal and financial information must remain within the territorial boundaries
  of Ghana. Only non-sensitive, front-end services may be hosted in the cloud", citing the
  Cybersecurity Act, 2020 (Act 1038) and Act 843.

Sources: https://www.bog.gov.gh/wp-content/uploads/2020/06/Cyber-Information-Security-Directive-2026.pdf ;
https://www.bog.gov.gh/wp-content/uploads/2026/03/SPEECH-BY-GOVERNOR-DR.-JOHNSON-PANDIT-ASIAMA-AT-THE-LAUNCH-OF-THE-CYBER-AND-INFORMATION-SECURITY-DIRECTIVE-2.pdf

**So the production database and the server that handles customer data must be in Ghana.**
AWS, Google Cloud and Azure have no cloud region in Ghana (nearest: AWS Cape Town, Google
Johannesburg; from search results, not their own region lists), and Render runs in Europe and
the US. They can only host non-sensitive parts (such as the app's static files), with approval.
The Render test site is fine for test money and test data only, never real customers.

**Also affected:** Twi speech goes to Khaya AI, which may process in the US or EU (their terms
§6.11). Recordings are personal data, so this is a cross-border transfer that needs the lawyer's
view and probably Bank of Ghana approval before launch (or a Ghana-hosted Twi model later).

### Production hosting: options in Ghana

From search results and the providers' own pages; prices and certificates must be confirmed
with each provider in writing.

| Option | What it is | Fits the app | Work for us |
|---|---|---|---|
| **A. Managed servers in an Accra data centre** *(recommended)* | Virtual or dedicated servers rented from a Ghana provider in a Tier III Accra facility, e.g. Hodi (VPS from about US$119/month), Web4Africa, ConnectGH; or the government's NITA National Data Centre cloud | Yes: the app is one Node server and one database file | Low: provider runs the hardware; we run the app, backups (to a second site in Ghana), monitoring |
| **B. Our own servers in colocation** | Our hardware in Equinix AC1 (MainOne, Appolonia, Tier III), Digital Realty ACR2 (1.7 MW, opened late 2025) or Onix Accra 1 (Tier IV, Amrahia) | Yes | High: buy, ship and run servers; needs ops staff |
| **C. A plus a global CDN for the app's files** | A for the server and data; the web app's static files (no customer data) on a CDN | Yes, faster first load | Low, but needs Bank of Ghana approval for the cloud part |
| **D. Big cloud outside Ghana** (AWS Cape Town, Europe) | Not allowed for the database under the CISD, as the Governor explained it | No | n/a |

Sources: https://hodi.host/gh/ ; https://www.pulse.com.gh/articles/business/domestic/best-hosting-in-ghana-8-promises-web4africa-makes-to-ghanaian-businesses-2024072413401274225 ; https://connectgh.org/ ;
https://www.datacenters.com/nita-ghana-primary-ghana-national-accra ;
https://www.equinix.com/data-centers/europe-colocation/ghana-colocation/accra-data-centers ;
https://www.intelligentcio.com/africa/2025/12/08/digital-realty-expands-presence-in-west-africa-with-first-data-centre-in-ghana/ ;
https://datacenterdynamics.com/en/news/ghanas-vice-president-opens-onix-tier-iv-data-center

**What to ask each provider:** Tier III certificate (Uptime Institute), ISO 27001 and SOC 2 or
similar, a second Ghana site for backups and disaster recovery, a contract with the audit, exit
and deletion clauses of CISD s.84, encryption with our own keys, and whether other Bank of
Ghana licensed institutions host with them.

## 9. Real trigger for automatic rules: ✅ decided (for now): "Check now"

- **Decided (Dec 2026):** a "Check now" button. The user types the balance their phone shows
  (nothing secret), and the rule prepares a transfer that still waits for their approval. Only
  one can wait at a time. Built: `POST /automation/rules/:id/check` and the button on MTN rule
  cards. A partner with incoming-money notices (decision 2) would replace it later.

- **The problem:** MTN's API gives no notice when money arrives and no customer balance. So
  an MTN rule's "money arrived" is simulated today.
- **Options:**
  - a partner from decision 2 that sends incoming-money webhooks and balances;
  - the user starting the check by hand ("Check my rule now");
  - a time-based check, once balances are available.
- **What it unlocks:** automatic rules that run in real life, not only in the demo.

## 10. Product name and brand: kept open (18 Dec 2026): "Voice Finance" stays a working name

- **What the PRD says:** "Product name: Not selected." "Brand identity and colours: Not
  selected." The addendum says to finalise the name and visual identity with the co-builders
  "prior to Phase 1C pilot".
- **Decided for now:** keep the working name until the co-builders agree. It appears only in the
  browser tab title: "Voice Finance" in the real app (`LIVE_TITLE` in `app/vite.config.ts`), and
  "Voice Finance — Prototype (Demo)" in the prototype build (`app/index.html`).
- **Colours chosen (18 Dec 2026):** the "glowing night" look, dark first: Indigo #171C46,
  Night #080D25, Blue #176BFF, Cyan #00D9FF, Mint #34D6A0, Violet #853BFF, Light #F7F8FA
  (`docs/design-direction.md`). The name is still open. Screens, messages
  and alerts say "your financial assistant" and use no name, so the real name is a one-line change.
- **What it unlocks:** app store listings, a domain, and partner and licence applications, which
  ask for a name.

### What we found (December 2026)

- **Names to avoid:**
  - *"Kasa":* "Kasa-Cash" is a voice-based mobile-money idea, and the government said it would
    secure intellectual property rights for it
    ([Asaase Radio](https://asaaseradio.com/ursula-owusu-ekuful-ghana-to-secure-intellectual-property-rights-for-kasa-cash)).
  - *"Sika…":* the space is crowded:
    - Sika ([TechCabal](https://techcabal.com/2015/11/23/sika-wants-ghanaians-to-pay-less-on-money-transfers/));
    - SikaFX ([Graphic](https://graphic.com.gh/business/business-news/sikafx-launches-revolutionary-money-transfer-services-in-ghana.html));
    - Sikaflow ([Graphic](https://www.graphic.com.gh/adverts/sikaflow-goes-nationwide-ghanas-all-in-one-business-management-platform-for-msmes-now-live-on-android-and-pos-terminals.html));
    - SikaCash; SikaBooks.
  - *"Boafo":* Solis uses it for a loan product
    ([GhanaWeb](https://www.ghanaweb.com/GhanaHomePage/business/Solis-launches-mobile-banking-app-and-039-Boafo-Pa-Loan-039-for-Ghana-039-s-informal-sector-1988065)).
- **Competitor to note:** Kowri already offers "pay with voice"
  ([Citi Newsroom](https://citinewsroom.com/2025/04/kowri-introduces-pay-with-voice-for-mobile-payments/)).
  Kowri is also a partner candidate (decision 2).
- **No "bank" in the name:** Act 930 s.23 says only a licensed bank may hold itself out as a
  bank or use the word "bank" or its derivatives in the name it trades under
  ([Act 930](https://www.africa-laws.org/Ghana%5Cbanking%20and%20finance%20law%5CBanks%20and%20Specialised%20Deposit-Taking%20Institutions%20Act,%202016%20(Act%20930).pdf)).
  Our own licence (decision 1) is a payment licence, not a banking licence.

### Checklist when the co-builders have a name

1. **ORC name search.** The Office of the Registrar of Companies refuses names that are the same
   as or similar to existing ones "in sound, look, word"
   ([ORC](https://orc.gov.gh/service/business-registration/)). Its online search is not
   complete ([ORC FAQ](https://orc.gov.gh/faq/)), so also ask at an ORC office.
2. **Trademark.** Search and file at the Registrar-General's Department, the IP office named in
   [WIPO's Ghana profile](https://www.wipo.int/en/web/country-profiles/gh). File for financial
   services and software. The lawyer should run this together with the licence application.
3. **No "bank"** or anything that sounds like it (Act 930 s.23). Avoid names that suggest
   government backing.
4. **Twi check.** Have a native speaker (decision 4) confirm the name's meaning, how it is
   said, and that it has no bad meaning in Twi, Ga, Ewe or Fante.
5. **Speech check.** The voice assistant must hear and say the name correctly in English and
   Twi. Add it to `eval/` and try it with Khaya.
6. **Domain and stores.** Check the `.com.gh` and `.com` domains, the Google Play and App
   Store names, and the social media handles.
7. **Similar products.** Search app stores and Ghanaian news for close matches, as above.
8. **Then in the code:** change the title in `app/index.html`, add a brand colour in
   `app/src/styles.css` (the PRD says colours are chosen during branding), and add the app
   icon. That's all, because the screens don't name the product.

## 11. Pricing, subscriptions and commissions: ✅ decided (18 Dec 2026): free during the pilot, then test prices

- **Decided:** option A below. The app is free during the pilot, and it counts which feature
  areas each account uses (counts only: no amounts, names or words). After the pilot we run price
  interviews, aiming for free basics plus paid premium features (option B). No payment screens
  and no prices exist in the code. A fee on each payment (option C) needs the lawyer and the
  Bank of Ghana first.
- **Built:**
  - Profile says "Free during the pilot. We will tell you before anything costs money. Your
    provider's own fees still apply."
  - The app sends `POST /usage {area}` when a screen opens. It is stored as one count per
    account, day and area (`feature_use`, migration 28).
  - Counts are deleted after 12 months and when the account is closed.
  - The privacy summary says so.
  - Admin → Language and AI shows totals per area (accounts and times opened), never one
    customer's counts.
- **Commissions:** unchanged. They use the rates from each agent's own agreement, entered per
  network.
- **Still to do (outside the code):** price interviews with pilot users; the lawyer to confirm
  how fees must be disclosed before any charge.

- **What the PRD says:** basic consumer services are "free or affordable". Premium consumer
  features, advanced automation, agent intelligence (monthly) and business tools are
  subscriptions. Banks and institutions pay for licensing or white-label use. "Pricing and
  subscriptions: requires customer validation." "Any transaction-related revenue must be
  transparent and compliant with applicable agreements and regulations." Section 47:
  pricing is unresolved, "do not invent them in generated code".

### What we found (December 2026)

- **People in Ghana react strongly to new fees.** The 1% E-Levy on electronic transfers
  was abolished on 2 April 2025
  ([Graphic](https://www.graphic.com.gh/business/business-news/mtn-ghana-abolishes-1-e-levy-as-new-tax-reforms-take-effect.html),
  [EY](https://www.ey.com/en_gl/technical/tax-alerts/ghanas-parliament-amends-tax-laws-following-the-2025-budget-statement-presentation)).
  In May 2026 the Bank of Ghana told MTN's MoMo company to suspend a planned 0.75%
  wallet-to-bank fee after public backlash. It said fee changes must be "introduced fairly"
  and "protect consumers"
  ([MyJoyOnline](https://www.myjoyonline.com/bog-directs-mtn-to-halt-0-75-charge-on-momo-to-bank-transfers-from-june-1/),
  [Graphic](https://www.graphic.com.gh/business/business-news/bank-of-ghana-suspends-proposed-mtn-momo-to-bank-transfer-fee.html)).
  In July 2024 MTN dropped a planned rise in the cash-out fee for the same reason
  ([MyJoyOnline](https://www.myjoyonline.com/mtn-ghana-rescinds-decision-to-increase-momo-cash-out-fee/)).
- **The law expects fees to be open.** Act 987 aims to give e-money customers "adequate
  transparency, fair treatment and effective recourse"
  ([Act 987](https://ghalii.org/akn/gh/act/2019/987/eng@2019-05-14)). The Bank of Ghana
  published draft Disclosure and Transparency Guidelines for payment service providers in
  2022 ([Digital Policy Alert](https://digitalpolicyalert.org/event/26997-bank-of-ghana-issued-draft-disclosure-and-transparency-guidelines-for-digital-financial-services-for-payment-service-providers)).
  We could not confirm whether they were made final, so the lawyer should check that.
  A per-transaction fee of our own would be a new charge on payments and would face the
  same scrutiny as the fees above.
- **There is no clear local price to copy.** We found no published monthly price for a
  Ghanaian money-management app. The local bookkeeping tools we found (for example SikaBooks)
  offer free trials but don't publish prices in their search listings. A real price has to
  come from asking customers, as the PRD says.
- **Agent commissions are paid by the networks, not by us.** MTN's help centre lists
  cash-out commissions of 1% for GH₵50–2,000 and GH₵20 flat above that
  ([MTN Ghana](https://help-center.mtn.com.gh/hc/en-us/articles/17409417069714-What-are-the-new-Agent-commissions-for-cash-out-transactions)).
  Older press reports give 0.4% and GH₵8, and the MTN page has no date. The app should
  therefore keep using the rates each agent's own agreement gives (the agent dashboard
  already records them per network). It should not hard-code a public table.

### Options

| | What customers pay | For | Against |
|---|---|---|---|
| **A. Free during the pilot, then decide** | Nothing in the pilot. Measure which features people use, then run price interviews before launch | Fits "requires customer validation"; no fee backlash; no billing to build before the licence | No revenue in the pilot |
| **B. Free core, paid premium now** *(PRD model)* | Basic features free; subscriptions for automation, agent and business tools | Matches the PRD; revenue sooner | The price would be a guess today; needs billing and refunds, and the licence first |
| **C. Small fee per payment** | A charge on each payment | Revenue grows with use | The kind of charge the Bank of Ghana suspended in May 2026; needs disclosure and approval; hurts trust |
| **D. Paid by banks and partners only** | Nothing for customers; banks pay for licensing or white-label use | No consumer fees | Depends on partner deals that don't exist yet |

**Recommendation: A now, aiming for B after the pilot.** Never use C without the lawyer and
the Bank of Ghana agreeing first. In the app this means:
- show "Free during the pilot" in Profile;
- record anonymous counts of which feature areas each account uses, so we know what people
  would pay for;
- make no payment screens and set no prices.

- **What it unlocks:** a clear message to pilot users, and feature-use numbers to bring to
  price interviews.

## 12. Data retention periods: decided (18 Dec 2026), lawyer to confirm

- **What the PRD says:** "Requires compliance assessment." No raw voice recordings by default.
- **Decide with legal advice:** how long to keep transactions and receipts, security records,
  notices and dispute files, and what happens on account deletion.
- **What it unlocks:** automatic clean-up jobs and the retention text in the privacy screen.
- **What's in the app now:** no audio is kept. Profile can delete the user's data on the
  device; deleting their data on the server isn't built yet, and waits on these periods.
- **Proposal (18 Dec 2026):** `docs/RETENTION.md`: money, identity, fraud, complaint and audit
  records 5 years (Act 1044 s.32, from the later of the transaction and account closure);
  notices and assistant figures 12 months; sessions 90 days; codes 24 hours.
- **Decision (18 Dec 2026):** approved as proposed, for the lawyer to confirm before launch.
  Built: the daily clean-up job (`src/db/retention.ts`) and the periods in the privacy screen
  (onboarding and Profile), and account closure (Profile → Close my account).

## Also open in the PRD

- **Launch date:** not determined.
- **Co-builder roles:** the split between engineering and partnerships.
- **Pre-settlement money splitting:** needs the partner to support it (decision 2).
- **Personal account direct debit:** needs provider approval (decision 2).
- **Agent API access:** needs agreements with each network (decision 2).

## Things that need no decision

The app works end to end as a prototype. It understands requests in English and Twi
(typed). Connected accounts, payments, bills, cash, insights, disputes, safety checks,
agent and business dashboards, the admin portal and automation all run against simulated
providers. MTN MoMo runs against its real sandbox.
