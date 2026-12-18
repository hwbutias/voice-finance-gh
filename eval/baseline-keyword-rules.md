## Typed text → Keyword rules (no AI, free)

| Language | Cases | Fully correct | Right intent | Unclear (asked again) |
|---|---|---|---|---|
| English | 25 | 92% | 92% | 0% |
| Twi | 10 | 70% | 90% | 0% |
| Mixed | 6 | 67% | 83% | 0% |
| **All** | 41 | 83% | 90% | 0% |

Not fully correct:

- `en-cancel` (wrong): intent: expected cancel_action, got help_request
- `en-dispute` (wrong): intent: expected transaction_dispute, got help_request
- `tw-send-words` (wrong): amount_minor: expected 10000, got none
- `tw-dispute` (wrong): intent: expected transaction_dispute, got money_transfer
- `tw-airtime` (wrong): recipient: expected self, got none
- `mx-send-2` (wrong): recipient: expected contact_name, got none
- `mx-bill` (wrong): intent: expected bill_payment, got help_request; amount_minor: expected 8000, got none

_Twi and mixed sentences are unreviewed drafts; check them with a native speaker before relying on these numbers._
