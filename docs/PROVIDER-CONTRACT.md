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

## What to ask Kowri for during onboarding (deferred)

Running these checks against Kowri's test environment (UAT) needs:

1. **UAT credentials.** They are entered in a secure form, never pasted in chat.
2. **The API documentation:** a PDF, Postman collection or OpenAPI file. Their site is behind a
   browser check that automated tools can't pass.
3. **Test numbers or controls** for each outcome:
   - a wallet that approves the payment prompt;
   - one that declines it;
   - one that stays pending and then settles;
   - one that fails.
   Without these, checks C09 to C14 are skipped and must be checked by hand on a test phone.
4. **A name check (name enquiry)** for mobile money numbers and bank accounts, returning the
   registered name.
5. **How repeats are handled:** whether our reference (one per payment) is used as an
   idempotency key, so a repeated request never charges twice (C10, C11).
6. **Fees:** whether fees can be quoted before the customer approves (C06).
7. **Callbacks:** their format, and how they are signed, so the server can trust them.
8. **Standing approvals (direct debit mandates):** whether they are offered (C15). The PRD
   addendum lists this as something to verify.
