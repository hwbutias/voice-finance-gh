# Hubtel connection (real mode, step 2)

Status: **built and tested against Hubtel's documented examples.** It has not yet moved real
money: that needs a Hubtel merchant account, its keys, the server on Hubtel's allow-list, and
written confirmation from Hubtel and the lawyer that the money flow below is allowed.

Code: `src/provider/hubtel.ts` (payments, name check, SMS), `src/provider/hubtel-store.ts`
(payments in progress, callbacks), `src/server/live.ts` (settings and callback address).
Tests: `tests/hubtel.test.ts`, and the real-mode browser test (`e2e/live.spec.ts`), which runs
the whole journey through this code against a fake Hubtel that answers with Hubtel's examples.

## Sources

Hubtel's developer site refuses automated readers, so it can't be read from the build machine.
Everything is built from these, which the team prepared from Hubtel's pages:

- `docs/hubtel/hubtel-companion-2026-12-18.pdf`: the documentation companion (hosts, paths,
  fields, example replies and callbacks, status values, response codes, SMS).
- `docs/hubtel/hubtel-pack-2026-12-18.pdf`: the first summary.

Nothing beyond them is assumed. Where they say a detail is not published, the code treats it as
unknown (see "What the code does not assume").

## How money moves (decided 18 Dec 2026: collect, then pay out)

1. **Name check.** Before anything, Hubtel's wallet check gives the recipient's registered name;
   the person confirms it. The check takes the network, and the app never guesses a network
   from a number's prefix, so it asks MTN, Telecel (`vodafone-gh`) and AT (`tigo-gh`) in turn.
2. **Collect.** Direct Receive Money asks the sender to approve the total (amount + agreed fee)
   on their own phone. `0001` only means "accepted, waiting". If Hubtel says it will ask for a
   different amount than the app showed, the person is told to decline, and that payment is
   never paid out.
3. **Confirm.** The collection status check must say `Paid` for exactly that total.
   A decline shows in the status check only as `Unpaid`; Hubtel's callback says `2001`. With
   both, the payment ends as declined (nothing is paid out). A callback never overrides `Paid`.
4. **Pay out.** Only then does Direct Send Money pay the recipient from the disbursement
   account. `0001` means "accepted": the app tracks it ("don't send it again") until the payout
   status check says `success`.
5. **If the payout is refused or unclear,** the payment is flagged for the team and the app
   says the result isn't known yet (never "no money moved", because the sender's money did move).
   The team returns or completes it by hand: `npm run hubtel:review` lists these payments with
   their Hubtel references. It also asks Hubtel about payments that ended in the app without a
   payout in the last 14 days, in case one was collected anyway (a late approval after a
   cancel). No automatic refund until Hubtel and the lawyer confirm one.

Day-to-day running and the first real payment: [GO-LIVE.md](GO-LIVE.md).

**Finishing without the app.** The person doesn't have to keep the app open. When Hubtel's
receive callback arrives, the server runs the same step as the app's "I've approved it" (step 3
then 4) at once; and every minute it does the same for payments still waiting for approval after
five minutes, for up to a day (Hubtel: "if the final callback has not arrived after five minutes,
use the collection Transaction Status endpoint"). Older ones are listed by the daily review.
The status check still decides; the callback only says "check now". `src/server/payments.ts`
(`reconcileApprovals`), `src/server/live.ts`, `src/server/site.ts`.

Never twice: each step has its own ClientReference (from our transaction ID, 35 characters),
saved before the call. On a timeout or server error the step's status is checked; nothing is
resent automatically, even after a restart. Two taps at once make one payout.

## Callbacks

Hubtel posts results to `{PUBLIC_URL}/api/hubtel/callback/receive` and `.../send`. They aren't
signed (Hubtel: no production signature in v1), so they are only accepted from Hubtel's
documented address (`18.202.122.131`, or `HUBTEL_CALLBACK_IPS`), stored as received, and never
decide anything on their own: decisions come from the status checks. A receive callback for a
known payment starts its status check at once (after Hubtel gets its `200`). The full body is
kept, so Hubtel's identifiers (TransactionId, OrderId where sent) are there for the team.
Callbacks that match no payment here are listed by the daily review. The site password (if
any) doesn't block them. The address check uses the first `X-Forwarded-For` entry, so the
server must sit behind a proxy that sets it.

## What the code does not assume

- **Payout status values:** Hubtel documents `success` only. Any other value is "unknown" and
  flagged for the team, never read as a failure.
- **Automatic refunds:** none (see above).
- **Callback authenticity:** callbacks never move money.
- **Balances:** Hubtel doesn't share a person's wallet balance, so the app doesn't show one.

## Setting it up

Settings (template: `.env.example`), all in the server's secret settings, never in the code:

| Setting | From |
|---|---|
| `HUBTEL_API_ID`, `HUBTEL_API_KEY` | Hubtel: Programmable keys > Payment keys |
| `HUBTEL_COLLECTION_ACCOUNT`, `HUBTEL_DISBURSEMENT_ACCOUNT` | Hubtel: Account IDs |
| `HUBTEL_FEE` | the agreed fee the sender pays: `0`, `1%`, `0.50` or `1%+0.50` |
| `HUBTEL_SMS_CLIENT_ID`, `HUBTEL_SMS_CLIENT_SECRET`, `HUBTEL_SMS_FROM` | Hubtel SMS keys and the approved sender name (at most 11 characters) |
| `PUBLIC_URL` | the site's https address |

Half a set is reported by name when the server starts, and none of it is used.

Names used elsewhere: some Hubtel guides say `HUBTEL_SMS_SENDER_ID` (here `HUBTEL_SMS_FROM`) and
`HUBTEL_CALLBACK_URL` (here built from `PUBLIC_URL`: `{PUBLIC_URL}/api/hubtel/callback/receive`
and `/send`). Use the names in this table: they are what the code reads.

Before the first real payment:

1. Hubtel merchant account, with Receive Money, Send Money, the status checks, wallet
   verification and SMS enabled.
2. The server's IP address on Hubtel's allow-list (their Retail Systems Engineer).
3. The sender name approved for SMS.
4. The disbursement account funded.
5. Hubtel's go-live checks passed.
6. Written confirmation (Hubtel and the lawyer) that collect-then-pay-out is allowed under the
   licence and agreement, with the fees and limits.

## To ask Hubtel (in writing)

- Every payout `transactionStatus` value and whether it is final.
- The exact callback for a failed Receive Money, for each network.
- Any callback authentication beyond the source address.
- Sender name rules, lead times and limits for sign-in texts.
- Sandbox hosts and test numbers, and which APIs are enabled for this account.
- Fees, limits, scopes, allow-listed IPs, and the collect-then-pay-out confirmation.

## Connection check

`npm run hubtel:check` (`src/provider/hubtel-check-cli.ts`) lists which Hubtel settings are
set, then calls `HubtelProvider.checkConnection()`: a GET to the collection status check and to
the payout status check with a reference that was never used (`vfx` + 32 hex). Nothing is
collected, sent or charged. 401 means wrong keys, 403 not on the allow-list, an answer about the
unknown reference means the keys and allow-list work. `--sms 024…` also sends one test SMS.

## Not in Hubtel's documents we have

Bank transfers (paying a bank account) aren't covered by the documentation pack or the
companion, so they aren't built. In real mode the assistant says up front that sending to bank
accounts isn't available yet. To add them we need Hubtel's official documentation for that
service.
