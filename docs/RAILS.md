# Payment rails: catalog, intents and routers (Batch 1)

Shared TypeScript in `src/rails/`, no screens touched. Tests: `tests/rails-*.test.ts`.

| File | What it holds |
|---|---|
| `catalog/ghana_ussd_catalog.json` | 28 flows (wallets, utilities, blocked flows) and 23 standalone telco codes |
| `catalog/ghana_banks_catalog.json` | The 23 banks of the brief plus GhanaPay |
| `types.ts` | `UssdFlow`, `PaymentIntent`, `BankPaymentIntent`, `RouteDecision`, `BankDisputeDossier`, `OpenBankingConsent`, `PendingRuleIntent` |
| `catalog.ts` | Loads and checks the catalogs, lookups, `SensitiveFlowBlockedError`, intent checks, single-field edits, tel: links |
| `router.ts` | `routeExecution`: `API_PUSH`, `ANDROID_USSD` (drive to PIN, or open only), `GUIDED_HANDOFF`, `UNAVAILABLE` |
| `bank-router.ts` | `routeBank`: Open Banking (consent only), licensed GIP (MoMo→bank only), bank app assist, bank USSD |
| `reconcile.ts` | Lock a stuck transfer (`PENDING_GIP_RECONCILE`), never resend; the redacted bank dispute dossier |
| `rules.ts` | Balance rules produce a reminder that opens the confirmation card, never a payment |
| `ai-tool.ts` | Tool definitions (JSON Schema), system instruction and handler: a model looks codes up instead of inventing them |

## What is and isn't confirmed

- **Every code is from the owner's brief of 19 Dec 2026 and is marked `needsLiveVerify`.** None
  has been checked with the provider yet. Routers pass the flag on so screens can say "not yet
  confirmed".
- **Menu paths exist only for MTN send and balance**, using the words the Android app already uses
  (`app/src/native/bridge.ts`, `MTN_MENUS`), plus MTN "Other Networks" from the brief. Every other
  flow, including all bank menus, has no steps: the Android engine opens the code and the person
  goes through the menu. Nothing guesses a menu number.
- **Telco codes without a stated purpose** (e.g. MTN `*198#`, Telecel `*505#`) are listed with
  `purpose: null`. AUDIT_VAS and SIM_CHECK have no code until one is confirmed.
- **Blocked on every rail:** change or reset PIN, KYC upgrade, linking a bank with a one-time code,
  ECG's one-time-code service (`*713*414#`), and Telecel `*134*PIN#` (the PIN would be part of the
  dialled code).
- **No bank app package names or toll-free numbers** are listed until verified, so the app never
  opens the wrong app or gives a wrong number.
- **The 30-minute GIP window and the GH₵1–100,000 payout limits** come from the brief; confirm
  with the partner. Limits are inputs to the router, not constants.

## Routing in one line each

- Online and the connected partner covers the flow (send needs collection **and** payout): API.
- Android otherwise: its own USSD engine (driven to the PIN only where the path is known).
- iOS and web otherwise: a guided hand-off with a `tel:` link (`#` as `%23`). They can't dial USSD
  silently or read its screens.
- Banks: no API can debit a person's own bank account without Open Banking consent, so only
  MoMo→bank uses the licensed GIP rail (collect, then pay out after an account-name check).

## Batch 2 needs

- The Kowri WebPOS UAT spec (the brief's endpoints are recorded here, not yet built). Note from
  `docs/PROVIDER-CONTRACT.md`: Kowri's WebPOS API only collects into our own merchant account, so
  person-to-person sends need a separate payout rail. The app's chosen partner is Hubtel
  (`docs/HUBTEL.md`), already built for collect-then-pay-out.
- Paystack's Transfers and Resolve Account docs, if that partner is chosen.
- A decision on the Android app: the existing Java app, or the Kotlin engine (milestone 1 is on the
  local branch `android-kotlin-m1`, not pushed).
