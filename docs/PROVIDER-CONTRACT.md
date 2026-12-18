# Provider contract

Every provider connection (the simulated ones, the MTN MoMo sandbox, and Kowri or another aggregator later) must
pass these checks before the app may use it. Code: `src/provider/contract.ts`. Tests:
`tests/provider-contract.test.ts`.

```sh
npm run provider:contract -- demo:mtn-momo     # a simulated provider
npm run provider:contract -- mtn-sandbox       # MTN's real sandbox (see docs/MTN-MOMO.md)
```

Each check reports one of:
- **PASS**
- **FAIL:** the app must not use this provider.
- **skip:** a sandbox control is missing. This must be resolved before going live.
- **n/a:** the provider doesn't offer that feature, which is allowed for optional ones.

| Check | What it proves |
|---|---|
| C01 | The provider describes itself. It offers everything the app needs to pay safely: the registered-name check, fee quote, its own approval prompt, sending, and status checks. |
| C02 | An unknown reference gives a clear "not found", not a crash. |
| C03 | A registered number returns the provider's registered name and network. |
| C04 | An unregistered number says so. **No name is ever invented.** |
| C05 | Balance is in whole pesewas, not negative, with a time. |
| C06 | A quote adds up (amount + fee = total) and hasn't expired. |
| C07 | Approval happens on the provider's own prompt. **The app never asks for a PIN.** |
| C08 | Nothing is sent before the user approves. |
| C09 | A declined approval sends nothing. |
| C10 | An approved payment debits exactly the quoted total. **Sending it again debits nothing more.** |
| C11 | **Three sends of one payment at the same moment debit once**, with one reference. |
| C12 | A sent payment can be looked up by its reference. |
| C13 | A delayed payment keeps its reference until the network settles it. |
| C14 | A failed payment debits nothing. |
| C15 | Standing approvals (if offered): stay within the limit, debit once per payment, refuse a different fee, and can be revoked. |

On every call, the provider must answer within 30 seconds and must not crash. A failure must be
an error the app knows, with a message.

The tests also feed the suite deliberately broken providers and confirm each fault is caught.
The faults include: debiting twice, inventing a name, a total that doesn't add up, asking for a
PIN in the app, sending before approval, debiting for a failed payment, changing a reference,
crashing, hanging, unknown errors, and not offering the name check.

Some sandboxes decide the outcome by test number instead of offering a control (MTN's does).
For those, the fixture names an account whose prompt is never answered, one that always
declines, and a recipient a payment to always fails. The same checks then run unchanged.

## Kowri WebPOS: what its API offers (read from Kowri's documentation, December 2026)

Source: Kowri's "WebPOS Merchant APIs" Postman documentation
(documenter.getpostman.com/view/8139575/TVYJ6HHZ). UAT: `https://kbposapi.mykowri.com/`,
live: `https://posapi.kowri.app/`.

**What it is:** a merchant *collection* API. Money moves one way, from a customer's wallet or
card into the merchant account that owns the credentials (that would be the business running
this app).

| Endpoint | What it does |
|---|---|
| `POST /webpos/listPayOptions` | Payment methods mapped to the merchant (MTN_MONEY, VODAFONE_CASH, AIRTELTIGO_MONEY, CARD), with the text to show before and during the prompt |
| `POST /webpos/createInvoice` | Creates an order (our `merchantOrderId`) with an amount, fees and grand total |
| `POST /webpos/processPayment` | Sends the wallet prompt for an OPEN order; the customer approves on their phone |
| `POST /webpos/payNow` | Creates the order and sends the prompt in one call |
| `POST /webpos/checkPaymentStatus` | Status by our `transactionId` (wait about 30 seconds, then poll every minute) |
| `POST /webpos/getInvoice`, `getInvoiceSummary`, `cancelInvoice` | Read or cancel an order |
| Callback (POST) | `FULFILLED` or `UNFULFILLED_ERROR`; set per payment with `webhookUrl` |

**Authentication:** an `appId` header, and `appReference` and `secret` inside every JSON body.
The secure credential form only adds a header, so the two body values must be saved as
environment variables (`KOWRI_APP_ID`, `KOWRI_APP_REFERENCE`, `KOWRI_SECRET`) in the
environment's settings.

**Against the contract:**

| Contract need | Kowri WebPOS |
|---|---|
| Approval on the provider's own prompt (C07, C08) | ✅ processPayment / payNow |
| Fee known before approval (C06) | ✅ createInvoice returns fees and grand total before the prompt |
| Status and delayed settlement (C12, C13) | ✅ checkPaymentStatus |
| No repeat charge (C10, C11) | ⚠️ `transactionId` and `merchantOrderId` are ours, but the docs don't say a repeat is refused; "Only OPEN orders can be paid for" helps |
| Pay another person or a biller | ❌ not in this API: money can only go to our own merchant account |
| Registered name check (C03) | ❌ none |
| Balance | ❌ none |
| Refund after a failure | ❌ none |
| Signed callbacks | ❌ not documented; always re-check with checkPaymentStatus |
| Test numbers for each outcome | ❓ not documented; ask Kowri |
| Standing approvals (C15) | ❌ none |

So WebPOS alone can't carry the app's payments (send to a person, pay ECG or DStv). Kowri
would need to provide, or confirm, a payout or bill-payment API, a name check and a refund, or
WebPOS would be paired with another provider for the payout leg.

### Still to ask Kowri

1. **UAT credentials** (appId, appReference, secret), from a Kowri Merchant Acquiring rep.
2. **A payout, transfer or bill-payment API**, with a name check, if they have one.
3. **Test numbers** for approve, decline, pending-then-settles and fail.
4. **Whether a repeated `transactionId` is refused**, so a repeat never charges twice.
5. **How callbacks are signed.**
6. **Refunds:** how a collected payment is returned if the payout leg fails.
