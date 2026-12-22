# Voice Finance Ghana: audit against the MVP PRD (22 Dec 2026)

What the repository has today, what the PRD asks for that is missing, and the plan to build it.
Live site: voice-finance-test.onrender.com (real mode, before launch). Android app 0.3.9.

## 1. Current architecture

| Layer | What it is |
|---|---|
| Web app | React 19 + Vite + Tailwind (`app/`). The conversation logic runs in the page (`app/src/voice/session.ts`). |
| Android app | Native wrapper of the same site (`android/`, Java + Kotlin). It adds automatic USSD dialling and menu filling, native speech, contacts, SMS code reading, and a talk-without-opening assistant. |
| Server | Node 22 + TypeScript (`src/server`), one process. Endpoints are listed in `src/server/api.ts`. |
| Database | SQLite (`node:sqlite`) with 36 migrations (`src/db/schema.ts`). An encrypted off-site copy survives restarts on the free host. |
| AI | Keyword rules first (`demo-interpreter.ts`), then Groq's free plan for anything they aren't sure of (`groq-interpreter.ts`). Groq also writes free conversation replies (`groq-chat.ts`). Numbers are redacted before any AI call (`redact.ts`). |
| Speech | Twi: Khaya AI (speech to text and text to speech). English: the phone's own recognition and voice. |
| Payments | Rails module (`src/rails`) with adapters behind one interface: api-push (Hubtel/MTN, needs keys), android-ussd, guided hand-off, open-banking (off). The USSD and bank catalogs record each code's verification source. |
| SMS | Sign-in codes come from the owner's own SMS phone (vf-sms-gateway). |
| Hosting | Render free plan. The SMS phone's polling keeps it awake. |

## 2. Works today (real, live)

- **Sign-up and sign-in** with real SMS codes. Profile with name, language, low-data mode, text size, voice consent, devices, sign-out and delete.
- **Conversational assistant** in English, Twi, mixed and Pidgin:
  - understands requests; asks for missing details ("How much, and to whom?", "Who's your sister?");
  - keeps follow-ups and context;
  - answers free questions with the AI;
  - explains errors plainly;
  - never acts on the AI's word alone, because every draft is checked again and confirmed.
- **Voice**: tap-to-talk, hands-free voice mode, spoken replies (English via the phone, Twi via Khaya), and confidence gating ("say again").
- **Sending money, airtime/data balance, bills, loans, bank transfers and cash** through the person's own menus:
  - MTN *170#, Telecel *110#, AT *110# and 20 bank USSD codes;
  - the Android app fills MTN's menu by itself, and reads other menus aloud so the person picks by voice;
  - it always stops at the PIN;
  - confirmation comes first, with "Please confirm: send GH₵20.00 to 020 123 4567…", yes/no.
- **Networks screen**: MTN, Telecel and AT side by side, with codes, published steps and where each comes from.
- **Activity**: every menu payment is recorded with its status, from the network's own message (Android) or from the person.
- **Reminders**: recurring ("every Friday at 6pm") with push notifications. The notification opens the chat with the request typed in.
- **Safety**: scam warnings, PIN and code refusal (never sent anywhere), fraud report, pause sending.
- **Audit**: payments have a status history; admin audit tables exist; menu activity is stored per person.

## 3. Missing or incomplete against the PRD

| PRD item | State | What's needed |
|---|---|---|
| §4 WhatsApp-first channel | **Missing** | WhatsApp Cloud API webhook. The conversation engine has to move server-side, because today it runs in the web page. Meta credentials are needed. |
| §5B voice notes | Partly | The web/app microphone works. WhatsApp voice notes need server speech to text: Groq Whisper for English (on the same free key, to be verified) and Khaya for Twi. |
| §5C/D/E live airtime, data, transfers via API | **Blocked** | A payment partner (Hubtel or Kowri) with merchant keys. Today these run through the person's own USSD menu, which is real but manual. |
| §5F bill reference validation | Partly | Bills open the network's Pay Bill menu. Validating a meter or account number needs a biller API through the partner. |
| Photo/screenshot of a bill | Partly | Reading pasted bill text exists (`src/bill-text.ts`). Reading a photo needs OCR: on-device or Tesseract (free), then the same extraction. |
| §5G spending insights on real data | **Missing for real mode** | Insights read provider transactions, which are empty without a partner. They should also read `menu_activity`. |
| §5H searchable history | Partly | Activity has filters but no search, and no single list across sources. |
| §5I one-off reminders ("tomorrow", "on Friday") | Partly | Only recurring reminders exist. |
| Balance protection rules | Partly | Real balances need a partner. Spend caps per day or week can be real now, from Activity. |
| §5J dashboard with real data | Partly | No fabricated balances (a fabricated balance would break the PRD's rules). A spending summary from Activity is missing. |
| Rails: Kowri, GhIPSS (GIP) adapters | **Missing** | Adapters behind the existing `src/rails` interface. Both need credentials and onboarding. |
| Agent/ops dashboard with exceptions | Off in live | The staff portal exists but is off until staff sign-in has a channel. That could be SMS through the owner's phone. |
| Brand (Deep Indigo #171C46, Mint #34D6A0, Off-white #F7F8FA, Inter) | **Different** | The app uses the approved "glowing night" look. Restyling it is a design change. |
| §5C sandbox "clearly labelled" | **Conflict** | The owner's standing rule is "nothing demo"; the PRD allows a labelled sandbox. A decision is needed. |

## 4. Recommended architecture (next)

1. **Channel-neutral conversation engine on the server** (`src/server/conversation/`). It takes one message (text, transcript or extracted bill) plus the person's state, and returns replies, an optional confirmation card and an optional action. The web chat, WhatsApp and the Android assistant all call it. Confirmation state lives server-side (`pending_actions`), so "yes" on WhatsApp confirms exactly one stored action.
2. **WhatsApp adapter** (`src/server/whatsapp.ts`):
   - `GET /whatsapp/webhook` for verification, and `POST /whatsapp/webhook`, with each message's signature checked against `X-Hub-Signature-256` and `WHATSAPP_APP_SECRET`;
   - replies go out through the Graph API;
   - voice notes are fetched by media id, then transcribed;
   - images are fetched, then read with OCR, then bill fields are extracted;
   - WhatsApp can't dial USSD, so menu payments there send the code and steps as text, and partner payments go through the confirmation card.
3. **Rails adapters behind `src/rails`**: hubtel (exists), kowri, gip. Each one is off until its keys are set, and the router picks it by capability.
4. **Insights on `menu_activity` plus provider transactions**, through one history query.

## 5. Schemas and endpoints to add

```sql
-- Who a WhatsApp number belongs to (linked once by an SMS code from the web/app).
CREATE TABLE channel_links (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('whatsapp')), address TEXT NOT NULL, verified_at TEXT,
  UNIQUE (channel, address));
-- One proposed money action waiting for an explicit "yes" (any channel). Expires in 10 minutes.
CREATE TABLE pending_actions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, channel TEXT NOT NULL,
  kind TEXT NOT NULL, summary_json TEXT NOT NULL, idempotency_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('waiting','confirmed','cancelled','expired')),
  created_at TEXT NOT NULL, expires_at TEXT NOT NULL);
-- Inbound/outbound messages for the audit trail (text redacted; no audio or images kept).
CREATE TABLE channel_messages (id TEXT PRIMARY KEY, user_id TEXT, channel TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('in','out')), kind TEXT NOT NULL, text_redacted TEXT,
  provider_message_id TEXT UNIQUE, created_at TEXT NOT NULL);
-- Spend caps the person sets ("never more than GH₵500 a day"): checked before every confirmation.
CREATE TABLE spend_limits (user_id TEXT NOT NULL, period TEXT NOT NULL CHECK (period IN ('day','week','month')),
  max_minor INTEGER NOT NULL CHECK (max_minor > 0), PRIMARY KEY (user_id, period));
-- money_reminders gains one-off reminders: kind 'once' with an exact time.
```

| Endpoint | Purpose |
|---|---|
| `POST /conversation/message` | `{channel, text \| transcript \| bill}`. Returns `{replies[], card?, pending_action_id?}`. |
| `POST /conversation/confirm/:id` | Confirms exactly the stored action (idempotent). |
| `POST /conversation/cancel/:id` | Cancels the stored action. |
| `GET/POST /whatsapp/webhook` | Meta verification, and inbound messages. |
| `POST /channels/whatsapp/link` | Links a WhatsApp number to the account with an SMS code. |
| `GET /history?q=&from=&to=&kind=` | One searchable list (menu activity plus provider payments). |
| `GET /insights/summary?period=week\|month` | Spend by kind, by recipient, and the top category, from real records. |
| `GET/PUT /spend-limits` | The person's caps. |

## 6. Guardrails (all channels)

- **The AI proposes and never executes.** Only `POST /conversation/confirm/:id` after an explicit yes, matching one stored `pending_action`, can start a payment. Each action has one idempotency key, so a repeated "yes" can't send twice.
- **The card always shows** the recipient (name when known, plus the number), the rail and network, the amount in GHS, the fee (from the provider, or "the network shows the fee"), and the result of the spend-limit check.
- **No PIN or OTP, ever.** Messages that look like one are refused and not stored. On WhatsApp the reply says "Never share your PIN, not even with me." In the app, the microphone is off at the PIN.
- **PII redaction**: phone and account numbers are masked before AI calls and in `channel_messages`. Audio and images are processed in memory and not kept.
- **Statuses are only what the provider or network said**: pending, successful, failed or reversed. The audit trail is in `channel_messages`, `pending_actions`, `menu_activity` and the transaction history.

## 7. Build order (each step tested end to end before the next)

1. Insights and search from real Activity, one-off reminders, and spend caps. No credentials needed.
2. Server-side conversation engine, with the web chat moved onto it (same behaviour, same tests).
3. WhatsApp channel: text, then voice notes (English via Whisper, Twi via Khaya), then bill photos (OCR). Needs Meta credentials.
4. Payment partner: Hubtel or Kowri airtime/data, transfers and bills by API, with live status. Needs merchant keys.
5. Ops dashboard back on: sign-in, exceptions, failed and pending items.
6. Brand restyle to the PRD's colours, if confirmed.

## 8. Decisions needed from the owner

1. **Sandbox**: the PRD allows a clearly labelled sandbox; the owner's rule is "nothing demo". Keep "real only"?
2. **Brand**: switch to Deep Indigo, Mint and Off-white with Inter, replacing the approved "glowing night"?
3. **WhatsApp**: a Meta Business account, a WhatsApp number for the business, and Cloud API access. Meta's message pricing applies.
4. **Payment partner** for API airtime, data, transfers and bills (Hubtel or Kowri): merchant account and keys.
