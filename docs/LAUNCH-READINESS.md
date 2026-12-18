# Launch readiness (real mode with Hubtel)

Checked 18 Dec 2026 against the handover package's checklist (`CLAUDE_HANDOFF.md` and its
companion docs) and against the code. What is built is shown with its evidence; everything
else is marked **OWNER ACTION** or **HUBTEL ACTION**. No live payment, payout, refund or SMS has
been sent, and no Hubtel credentials exist yet.

## Repository

- Branch `claude/bold-shannon-r3smfm` (hwbutias/voice-finance-gh). Roadmap:
  [PRD-PROGRESS.md](PRD-PROGRESS.md). Decisions: [DECISIONS-NEEDED.md](DECISIONS-NEEDED.md).
- Site (decided 18 Dec: real only): the **real** site at your own domain on a server in an Accra
  data centre (decision 8), not rented yet. No public demo: the Render demo
  (voice-finance-test.onrender.com) is suspended, nothing deleted, auto-deploy off.

## Checks run on the release commit

| Command | Result |
|---|---|
| `npm run typecheck` | exit 0 |
| `npx vitest run` | 114 files, 1,275 tests passed |
| `npm run build` | exit 0 |
| `npm run e2e` (browser tests) | 27 passed |
| `npm run build:live` then `npx playwright test --project=live` | 2 passed |
| `npm audit` | 0 vulnerabilities |

There is no lint script in this project; TypeScript runs in strict mode.

## The handover package's claims, checked

| Claim | Found |
|---|---|
| `docs/HUBTEL.md`, `.env.example`, `docs/GO-LIVE.md` exist | Yes |
| Commit `076d33c` (declines, daily review) | Yes: "Go-live guide; Hubtel declines and the daily review" |
| 1,241 unit tests | That was the count at `076d33c`; now 1,275 (tests added since) |
| Collection statuses only `Paid`, `Unpaid`, `Refunded`; no invented `Failed` | Yes (`src/provider/hubtel.ts`, `collectionStatus`) |
| `2001` callback + `Unpaid` → declined; never overrides `Paid` | Yes; tests "a decline…" and "a 2001 callback never overrides a Paid collection" (`tests/hubtel.test.ts`) |
| `npm run hubtel:review` checks 14 days for late collections | Yes; now also lists approvals waiting over a day and callbacks matching no payment |

## Hubtel flow, checked against the package (Phase C)

| Rule | Where |
|---|---|
| Product: Direct Receive Money (collect) then Direct Send Money (pay out), not Online Checkout | Decided 18 Dec; `HubtelProvider` |
| Unique ClientReference, at most 36 characters | 35 characters per step, saved before the call; test "makes a ClientReference per step" |
| `0001` is pending, never paid | test "never pays out on '0001' alone" |
| Callbacks only from Hubtel's documented IP; stored; decide nothing | `src/server/live.ts`; tests "Hubtel's callbacks" |
| Duplicate callbacks can't pay twice | Payout requested once (`payoutRequested`), one request per payment at a time; test "two taps at once make one payout"; browser test counts one payout |
| No final callback after five minutes → status check | **New:** server checks every minute (`reconcileApprovals`); tests in `tests/api-payments.test.ts` |
| Timeout → status check, never a second charge | tests "a lost answer to Receive Money…", "when the payout's answer is lost…" |
| Amount mismatch → never paid out, flagged | tests "stops if Hubtel would ask… a different amount", "never pays out when the collected amount differs" |
| Late approval after a cancel → flagged, never refunded automatically | daily review (`collected_after_end`) |
| Unknown-reference callback → audited | **New:** listed by the daily review |
| Cancel or scam report can't mark a payment cancelled mid-payout; a payout for an ended payment is flagged | **New:** `tests/api-payments.test.ts`, `tests/hubtel.test.ts` (SECURITY-REVIEW #6) |
| Keys never in logs, the app or the repository | settings named, never printed; `npm run hubtel:check` prints none |
| Read-only key check before go-live | `npm run hubtel:check` (GO-LIVE step 5) |

Not built, on purpose: automatic refunds (need Hubtel's refund documentation and an approved
policy), bank payouts (not in the Hubtel documents we have), smart rules in real mode (Hubtel
shares no balances and has no standing approvals).

Not verified: Hubtel's online documentation and its `hubtel-integrate` skill could not be read
from here (developers.hubtel.com returns 403 to automated readers; code.hubtel.com doesn't
answer). The build follows the two PDFs you supplied (`docs/hubtel/`). From this sandbox, Hubtel's
status hosts answer `403` to made-up keys: they turn away servers that aren't allow-listed
before looking at keys.

## The Accra server

Ready to copy: [deploy/](../deploy/README.md) (service, Caddy with TLS 1.3 and the callback
IP rule, settings template without values, backups, restore drill, the daily Hubtel review
timer, and the alert that texts the team when any timed job fails). Steps:
[DEPLOY-GHANA.md](DEPLOY-GHANA.md) then [GO-LIVE.md](GO-LIVE.md) (§7: review exit codes, alerts
and recovery). The unit files pass `systemd-analyze verify` (systemd 255). Tests keep the
files, the guides and the settings templates in step, and every setting named in them is one the
code reads.

Start-up checked by hand: with no settings, real mode refuses and names each missing piece; with
placeholder settings it starts, `/healthz` answers 200, a callback from another address gets
403, and smart rules answer 503.

## OWNER ACTION

1. Apply for the Hubtel merchant account (business name and documents).
2. Rent the Accra server (DEPLOY-GHANA §1); choose and register the real site's domain (where
   it goes: GO-LIVE "Your domain"); send the server's public IP to Hubtel.
3. Put the keys into `/etc/voice-finance/env` on the server yourself (never in chat or the
   repository), then run `npm run hubtel:check`.
4. Fund the disbursement account.
5. Written confirmation from your lawyer that collect-then-pay-out is allowed under the
   licence path (decision 1); the Bank of Ghana licence or a licensed partner.
6. Choose the backup key holders and the second backup site (DEPLOY-GHANA §7).
7. Decision 4: who reviews the Twi, how many people, budget and date. The requirement, the
   work and "done when" are written from the PRDs in DECISIONS-NEEDED.md §4.
8. The invited phone numbers for the pilot (`VF_INVITED_PHONES`), and the team's phones for
   server alerts (`VF_ALERT_PHONES`).
9. An outside uptime check on `/healthz` and who it alerts.
10. Approve the first GH₵1 payment between two of the team's own phones (GO-LIVE §6), and
    approve the one test SMS (`hubtel:check --sms`).

## HUBTEL ACTION

1. Activate the merchant account with Receive Money, Send Money, both status checks, wallet
   verification and SMS.
2. Provide the API ID and key, collection and disbursement account numbers, SMS Client ID and
   Secret.
3. Allow-list the server's IP for every API on the account.
4. Approve the SMS sender name.
5. Confirm the agreed fee (`HUBTEL_FEE`) and limits in writing.
6. Answer in writing: every payout `transactionStatus` value; the exact failed Receive Money
   callback per network; callback authentication beyond the IP; refund API and policy;
   sandbox hosts and test numbers; that collect-then-pay-out is allowed on this account.

## Safe next step

The owner applies to Hubtel (OWNER ACTION 1) and rents the Accra server (2). Nothing else in the
code waits on a decision; the next code work comes from Hubtel's written answers.
