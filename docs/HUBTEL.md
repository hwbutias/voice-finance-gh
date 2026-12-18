# Hubtel connection (real mode, step 2)

Status: **waiting for the missing documentation pages** (list below). Nothing is built from
guesses: every URL, field and code the adapter uses must come from Hubtel's own documentation.

## Source

- `docs/hubtel/hubtel-pack-2026-12-18.pdf`: a summary the team put together from Hubtel's public
  developer pages (developers.hubtel.com). Those pages refuse automated readers, so they can't be
  read from the build machine. The pack itself says it is a guide, not the full reference.

## How money moves (decided 18 Dec 2026: collect, then pay out)

Hubtel moves money through the business's own Hubtel accounts:

1. **Collect.** "Direct Receive Money" asks the sender to approve the amount (with the fee) on
   their own phone. The money goes into our Hubtel collection account. This app never sees a PIN.
2. **Wait for the final result.** A first answer of `0001` only means "accepted, waiting". The
   final result comes to our https callback; if none arrives in 5 minutes, we ask the collection
   status check.
3. **Pay out, only after the collection is confirmed paid.** "Direct Send Money" pays the
   recipient from our disbursement account.
4. **If the payout fails,** the sender is paid back with "Direct Send Money" to their own wallet.
   An uncertain payout is never retried: its status is checked first (the payout status check),
   so nobody is paid twice.

Every step uses our own `ClientReference` (unique, at most 36 characters, stored before the call),
so a repeat can be recognised. Callbacks are handled once only, however often they arrive.

Because the money passes through the business for a few seconds or minutes, this needs the
licence (decision 1) and Hubtel's agreement to cover it. Your lawyer and Hubtel must confirm
that before real money moves.

## What the pack gives (enough for the requests we send)

| Service | Request |
|---|---|
| Receive Money | `POST https://rmp.hubtel.com/merchantaccount/merchants/{collection account}/receive/mobilemoney`: CustomerMsisdn, Channel, Amount, PrimaryCallbackURL, Description, ClientReference (CustomerName, CustomerEmail optional) |
| Send Money | `POST https://smp.hubtel.com/api/merchants/{disbursement account}/send/mobilemoney`: RecipientName, RecipientMsisdn, Channel, Amount, PrimaryCallbackURL, Description, ClientReference (CustomerEmail optional) |
| Collection status | `GET https://api-txnstatus.hubtel.com/transactions/{collection account}/status?clientReference=…` |
| Payout status | `GET https://smrsc.hubtel.com/api/merchants/{disbursement account}/transactions/status?clientReference=…` |
| Sign-in | HTTP Basic with the API ID and API Key; the server's IP address must be on Hubtel's allow-list |
| Networks | `mtn-gh`, `vodafone-gh`, `tigo-gh` (to confirm) |

## Still needed from Hubtel's pages (the pack doesn't have them)

Money can't be confirmed without these, so the adapter waits for them:

1. **The answers to Receive Money and Send Money:** a full example response (fields and codes).
2. **The callback Hubtel sends to our server:** a full example for a collection and for a payout,
   for success and for failure, and how to tell a callback really came from Hubtel.
3. **Both status checks:** a full example response, and every status value (for example "Paid",
   "Unpaid", "Refunded" for collections; the values of `transactionStatus` for payouts).
4. **Wallet name check:** the real server address (the pack only has a placeholder) and a full
   example response.
5. **SMS:** the "send a message" operation: address, fields, example response, and the sender
   name rules.
6. **Response codes:** the list of codes (`0000`, `0001` and the failure codes) and what each means.

Also from Hubtel (account manager): the account numbers, the IP allow-list process, fees, payout
limits, and whether a test (sandbox) facility exists.
