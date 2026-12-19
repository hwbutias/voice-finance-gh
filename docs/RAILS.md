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

## What is and isn't confirmed (checked 19 Dec 2026)

Every code from the brief was looked up on the provider's own pages. Each catalog entry has a
`verification` (status, date, source links). **"official" means the provider's own site says so;
every code still needs one live test on a real line** (`needsLiveVerify`). Codes marked
not_found, conflict or suspended are **never offered for dialling**: the routers fall back to an
API, the bank's app, or "not available".

### Wallets and bills

| Flow | Code | Status | What the check found |
|---|---|---|---|
| MTN MoMo | `*170#` | official | MTN help centre. Paths found: send (as the app uses), Pay Bill → ECG, Financial Services → Bank Services, My Wallet → Statements → Check Transaction Status (now the recovery flow for sends) |
| MTN data | `*138#` | official | MTN help centre: buy bundle → Buy Data Bundles → self/others → package |
| Telecel Cash | `*110#` | official | Send Money → Telecel Cash User → number → amount → reference → PIN (now driven to the PIN). ATM voucher: Withdraw Cash → From ATM, expires in 10 minutes, **Ecobank and Absa ATMs only** |
| AT Money | `*110#` | official | Code confirmed; menu paths not published. Legacy `*500#` not checked |
| GhanaPay | `*707#` | official | GhIPSS and GhanaPay pages |
| G-Money | `*422#` | official | GCB news page |
| Zeepay | `*270#` | **suspended** | On Zeepay's FAQ, but news reports say the Bank of Ghana revoked Zeepay's e-money licence effective 14 July 2026. Unavailable until confirmed |
| ECG | `*226#` | press | ECG statements quoted in the press; ECG says pay only through the Power App or `*226#` |
| Ghana Water | `*1010#` | **not found** | No bill-payment code found. GWCL's app listing uses `*1010*1010#` for one-time codes (never used). Bills only through a partner or GWCL's app |

### Banks

| Status | Banks |
|---|---|
| official (bank's own site) | GCB `*422#`, Ecobank `*770#`, Absa `*895#` (My Approvals: Others → Case Management → My Approvals), Stanbic `*715#`, Access `*901#`, CBG `*924#`, Bank of Africa `*840#`, FBNBank `*894#`, First Atlantic `*442#`, GTBank `*737#`, UBA `*822#`, Zenith `*966#`, OmniBSIC `*788#`, **NIB `*710#`** (the brief said `*804#`), GhanaPay `*707#` |
| press | Fidelity `*776#` (and Fidelity's App Store reply), ADB `*767#`, Prudential `*772#`, Republic `*414#` (nothing supports the older `*774#`) |
| third party only | CalBank `*771#` |
| **not found, not dialled** | Standard Chartered (`*977#` is StanChart **Nigeria**; an old Ghana page lists `*389*247#`/`*489*247#`, too old to use), Societe Generale `*989#`, UMB `*716#` (UMB has USSD banking but publishes no code) |
| **conflict, not dialled** | Fiaseman `*992#`: the only `*992#` found belongs to Atwima Mponua Rural Bank |

### Telco single codes

Confirmed: MTN `*156#` points, `*198#` Me2U airtime transfer, `*138#` data; Telecel `*126#` bundle
balance, `*700#` data, `*505#` SOS credit; AT `*111#` bundles menu, `*504#` balance, `*585#` data
sharing. **Blocked:** MTN and AT `*404#` (linking a Ghana Card to a SIM: identity registration),
Telecel `*134*PIN#` (the PIN would be in the dialled code). Not found after one search each:
MTN `*124#` (the app uses it for airtime balance), `*400#`, `*402*1#`, `*175*1#`; Telecel `*124#`,
`*127#`, `*516#`, `*558#`, `*578#`; AT `*124#`.

### Still from the brief only

- **Menu paths:** MTN transaction status and Telecel send come from the providers' own pages. MTN
  send and balance use the words the Android app already uses (MTN's page only says "reply 1 and
  follow the prompts"), and MTN "Other Networks" is from the brief. Every other flow, including all
  bank menus, opens the code and the person goes through it.
- **The 30-minute GIP window and the GH₵1–100,000 payout limits:** confirm with the partner.
- **No bank app package names or toll-free numbers** are listed until verified.

## Routing in one line each

- Online and the connected partner covers the flow (send needs collection **and** payout): API.
- Android otherwise: its own USSD engine (driven to the PIN only where the path is known).
- iOS and web otherwise: a guided hand-off with a `tel:` link (`#` as `%23`). They can't dial USSD
  silently or read its screens.
- Banks: no API can debit a person's own bank account without Open Banking consent, so only
  MoMo→bank uses the licensed GIP rail (collect, then pay out after an account-name check).

## Batch 2: adapters (built 19 Dec 2026, Hubtel as the partner)

| File | What it does |
|---|---|
| `adapters/api-push.ts` | `ApiPushAdapter` on the app's provider contract (Hubtel in production): the registered name first, then the fee quote; the person confirms that same name and total before the quote expires; approval on their own phone; submit (idempotent per transaction; "not approved yet" means wait); success only on the provider's final status; pending too long or unclear → `PENDING_RECONCILE`, never resent. `apiCapabilitiesFor` gives the router Hubtel's four send flows (MTN, Telecel, AT wallets, any network); a simulated provider counts for nothing. Hubtel's callbacks stay where they are (the server, IP-restricted) |
| `adapters/android-ussd.ts` | Turns an `ANDROID_USSD` decision into the JSON the existing Android bridge already runs (`window.VFNative.runUssd`): the menu by its words, number, amount, reference. No new native interface was needed |
| `adapters/guided-handoff.ts` | iOS and web: `tel:` link (phones only), a checklist ending with "PIN on the network's screen", copy buttons, warnings for untested or press-only codes. Items are structured, so the app words them in English or Twi. Siri: `shortcutLink()` for a Shortcut to open; the app checks the intent and shows the confirmation card. A link never sends anything and never carries a second confirmation |
| `adapters/open-banking.ts` | `OpenBankingAdapter`, `OAuth2MtlsClient`, `AccountInfoResponse`, `PaymentInitiationRequest`; the only implementation is off and refuses every call |

Checked: unit tests in `tests/rails-adapters.test.ts`, and the API push rail running on the real
Hubtel adapter with Hubtel's documented example replies (`tests/hubtel.test.ts`).

**Deliberately not built:**
- **Bank payouts over GIP with Hubtel:** Hubtel's documents in this repository don't cover them (its
  adapter refuses bank accounts), so `bankApiCapabilitiesFor` returns nothing for Hubtel and the
  bank router never picks the GIP rail. Needs Hubtel's "Send to Bank" documentation.
- **A native iOS App Intent:** there is no iOS app; the Shortcut link covers Siri until there is.
- **"Pause accessibility and open the bank app" on Android:** possible (an accessibility service
  can switch itself off), but no bank app links are verified and nothing on screen would call it
  yet, and it would mean another reinstall while 0.2.0 is being tested. Next Android update.
- **Screens (wired 19 Dec 2026):** the MTN card on iPhone and web now shows the catalog's steps with
  the person's own number, amount and reference, and copy buttons for each
  (`app/src/voice/guided.ts`, `UssdCard.tsx`). A Shortcut link (`?intent=…`) becomes an ordinary
  typed request in the chat, so the usual checks and confirmation apply; it is cleared from the
  address bar, and nothing is sent from a link (checked in `e2e/live.spec.ts`).

## Batch 2 needs (older notes)

- The Kowri WebPOS UAT spec (the brief's endpoints are recorded here, not yet built). Note from
  `docs/PROVIDER-CONTRACT.md`: Kowri's WebPOS API only collects into our own merchant account, so
  person-to-person sends need a separate payout rail. The app's chosen partner is Hubtel
  (`docs/HUBTEL.md`), already built for collect-then-pay-out.
- Paystack's Transfers and Resolve Account docs, if that partner is chosen.
- A decision on the Android app: the existing Java app, or the Kotlin engine (milestone 1 is on the
  local branch `android-kotlin-m1`, not pushed).
