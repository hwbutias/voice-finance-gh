# MTN MoMo sandbox connection

The app's first real provider connection is the **MTN MoMo Open API sandbox**
(momodeveloper.mtn.com). It moves **test money only**. Kowri, the first choice in the
PRD addendum, is deferred because its onboarding isn't available to us. Kowri is still a
possible partner.

Code: `src/provider/mtn-momo.ts` (adapter) and `src/provider/momo-sandbox.ts` (sandbox
set-up). Tests: `tests/provider-mtn-momo.test.ts` and `tests/api-mtn-momo.test.ts`, which
run against a stand-in that follows MTN's documented sandbox behaviour.

Everything is built from MTN's own documentation pages and OpenAPI definitions:
Collection, Disbursements and Sandbox User Provisioning. Nothing is guessed.

## Set it up (about 5 minutes, free)

1. Sign up at **momodeveloper.mtn.com** and confirm your email.
2. Under **Products**, subscribe to **Collections** and to **Disbursements**. These need no
   approval.
3. Your **Profile** page then shows a **Primary key** for each product. These are the two
   subscription keys.
4. Give the server the two keys as environment variables:
   - `MOMO_COLLECTION_KEY`: the Collections primary key;
   - `MOMO_DISBURSEMENT_KEY`: the Disbursements primary key.

   For the cloud environment, add them in the environment's settings, under environment
   variables. Never paste them into a chat.
5. Start the app (`npm run dev:full`). On first start, the server uses MTN's provisioning
   API to create its own sandbox API user and key for each product. It saves them in
   `.env.momo` (private to you, and git-ignored). Then it offers **MTN MoMo (sandbox)**
   under *Accounts → Add an account*.
6. Check the connection: `npm run provider:contract -- mtn-sandbox`.

Behind an HTTPS proxy (as on some cloud machines), Node needs `NODE_USE_ENV_PROXY=1`.
`npm run dev:full` sets it automatically when a proxy is configured.

## How a payment works

MTN's API is for businesses: there is no person-to-person API for a third-party app. A send
therefore works in two steps:

1. **The sender approves on MTN's own prompt.** The adapter uses Collection's "request to
   pay" for the amount plus the fee. MTN asks the sender's phone to approve it. The app never
   sees or asks for a PIN.
2. **The recipient is paid.** Once MTN reports the request successful, the adapter uses
   Disbursement's "transfer" to send the amount to the recipient.
3. **If the payout fails, the sender is refunded.** The adapter uses Disbursement's
   "refund" of the request to pay, so a failed payment costs the sender nothing.

Each request carries a reference made from our transaction ID, and MTN refuses a reference
it has seen before. So a repeated step never collects, pays or refunds twice. The adapter
also never pays out if MTN reports a different collected amount from the one quoted.

| App step | MTN call |
|---|---|
| Add an account | `GET /collection/v1_0/accountholder/msisdn/{n}/active` |
| Registered name | `…/active`, then `GET …/basicuserinfo` (given and family name) |
| Fee quote | None: MTN's API reports no fee. The sandbox has none. |
| Approve | `POST /collection/v1_0/requesttopay`, then the prompt on the sender's phone |
| Send | `GET /collection/v1_0/requesttopay/{ref}`, then `POST /disbursement/v1_0/transfer` |
| Status | `GET /disbursement/v1_0/transfer/{ref}` (refunds a failed payout) |

## Limits to know

- **Sandbox only.** The sandbox uses EUR as its currency and the environment name `sandbox`.
  The app shows amounts in cedis and the Demo badge. The dev server refuses to connect to a
  production MTN environment.
- **Adding an account doesn't prove ownership by itself.** MTN has no account-linking API.
  The app checks that the number is an active MoMo account. Ownership is proven on every
  payment, because only the account's own phone can approve MTN's prompt.
  - MTN's consent API ("bc-authorize") could prove ownership when the account is added. But
    its documentation doesn't say which scope to ask for, so it isn't used yet.
- **No balance.** MTN's balance call returns the business account's balance, not the
  customer's.
- **MTN numbers only**, and no bank, bill, cash-out or standing-approval payments through
  this connection.
- **Restarts are safe.** Each payment's references are saved in the database (table
  `momo_payments`, references and numbers only) when MTN's prompt is sent. A payment approved
  just before a restart is still paid out once, or refunded, afterwards. Fee quotes are not
  saved: after a restart, a payment not yet sent to MTN needs a new quote.
- **No callbacks.** MTN calls back only to a public https address. The app checks status
  instead, as MTN recommends.

## Standing approvals (pre-approval): checked, not built

Read from MTN's Collection OpenAPI definition and its "Pre-Approval" use case (December 2026).
MTN offers `POST /v2_0/preapproval` (the customer approves on their phone),
`GET /v2_0/preapproval/{referenceId}`, `GET /v1_0/preapprovals/msisdn/{number}` and
`DELETE /v1_0/preapproval/{id}`. MTN says that once approved, "the partner can debit the customer
account without authorization from the customer." It isn't built here, for three reasons:

1. **No limit at MTN.** A pre-approval has only a currency, a message and a validity time. The
   customer would approve *any* amount until it expires. The PRD wants mandates with limits, and
   a limit kept only in our app is weaker protection.
2. **The debit call isn't documented.** Neither the API definition nor the use case says which call
   debits under a pre-approval (request to pay has no pre-approval field).
3. **It can't be tested.** MTN's sandbox approves every request to pay from its normal test
   numbers on its own, so a debit "without a prompt" looks the same with or without a
   pre-approval.

To ask MTN: which call debits under a pre-approval, whether an amount limit or frequency can be
set, and how to test it. Until then, standing approvals stay simulated.

## Automation that asks each time (built instead)

Because pre-approval isn't usable, a rule on an MTN account uses `approval = 'each_time'`:

- Switching it on calls nothing at MTN. The destination must be a mobile money number MTN can
  pay (checked with the account-holder lookup), else `destination_not_reachable`.
- When money arrives, the sweep prepares the transfer (recipient verified, fee quoted,
  `awaiting_confirmation`, idempotency key `sweep-<execution>`) and sends a `rule_ready` notice.
- The user confirms it in the app, which starts the usual request to pay; they approve on MTN's
  prompt, then the app submits and the payout runs. Cancelling at any point moves nothing.
- **Trigger caveat:** MTN gives no incoming-money notice and no customer balance, so the
  rule's trigger is simulated here (`POST /dev/incoming` with `balance_after_minor`; required for
  live provider accounts). A production trigger is an open decision.

## Before going live (open PRD decisions)

- **The business role.** Collecting a customer's money and paying it out makes the business
  a payment service provider or aggregator. That needs a Bank of Ghana licence, or a
  licensed partner.
- **MTN Ghana onboarding.** Go-live needs a production API user and key from MTN's partner
  portal, the `mtnghana` environment, GHS, an IP allow-list for Disbursements, and a public
  https callback host.
- **Fees and commissions.** These come from the commercial agreement. The PRD leaves them
  open.

## Contract result

With MTN's published test numbers, the contract exercises every outcome:
- 46733123453: a prompt that is never answered;
- 46733123451: a declined prompt;
- 46733123450: an unknown number, and a payout that fails.

Against the stand-in, every check passes except these:
- C05 (balance) and C15 (standing approvals) are not offered;
- C13 is skipped, because the sandbox can't settle a waiting payment on request.

Against MTN's real sandbox (18 Dec 2026), the result is the same: 12 passed, 0 failed,
1 skipped (C13), 2 not offered. A test payment in the app also succeeded. Details are in
`docs/PRD-PROGRESS.md`.
