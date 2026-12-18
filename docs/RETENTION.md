# Data retention (decision 12)

Status: **approved 18 Dec 2026** for building; the lawyer from decision 1 still has to confirm it
before launch (this is not legal advice). The periods are in the privacy screen, and the clean-up
job below runs daily.

## The rules we have to meet

1. **Anti-Money Laundering Act, 2020 (Act 1044), section 32.** Accountable institutions keep
   books and records of customers and transactions "for a minimum of five years". Source: Bank
   of Ghana and Financial Intelligence Centre AML/CFT/CPF Guidelines (2025), section 3.12,
   which restates section 32:
   https://www.bog.gov.gh/wp-content/uploads/2026/01/AML-CFT-CPF-Guidelines-for-Foreign-Exchange-Bureaus-2025.pdf
   The guideline doesn't say whether the five years run from each transaction or from the end of
   the customer relationship (secondary sources disagree). **We use the safer reading: five years
   after the later of the two.** The Act's own text (CommonLII, GhaLII) blocks automated readers,
   so the lawyer should confirm the start date.
2. **Data Protection Act, 2012 (Act 843), section 24.** Personal data isn't kept longer than its
   purpose needs, unless a law requires it, it's needed for a contract or function, or the person
   consented. Records kept for statistics must be protected. (From summaries of the Act and the
   Data Protection Commission's compliance guidelines; the Act's text wasn't readable here.)
3. **Already in the PRD and the app:** no raw voice recordings are kept. Recordings sent to Khaya
   for Twi speech are deleted by Khaya within 30 days (their terms §6.8).

## Periods

| What | Tables | Kept for | Why |
|---|---|---|---|
| **Money records**: payments, their history and receipts, provider messages, automatic transfers, agent cash-in/out and reconciliations, account links | transactions, transaction_events, transaction_receipts, provider_callbacks, transaction_provider_context, momo_payments, hubtel_payments, hubtel_callbacks, automation_transfers, automation_executions, agent_transactions, agent_reconciliations, account_link_requests | **5 years** after the later of the transaction and account closure | Act 1044 s.32 |
| **Identity**: phone number, name, onboarding consent | users | **5 years** after account closure, then deleted | Act 1044 s.32 (customer records) |
| **Fraud and safety**: risk checks, scam reports, review flags, sending pauses, security events | risk_assessments, fraud_reports, review_flags, sending_pauses, security_events | **5 years** after the event | Act 1044 (suspicious-activity evidence) |
| **Complaints and disputes** | support_tickets, ticket_notes | **5 years** after the case closes | Disputes may be about money records |
| **Staff and audit trail** | admin_audit, staff_changes, feature_flag_changes, compliance_item_history | **5 years** | Shows who did what to customer records |
| **Business mode books** | businesses, business_entries, business_customers, business_invoices, business_invoice_lines, business_members | **5 years** after the entry | Same as money records. Check tax record rules with an accountant |
| **Notices** | notifications | **12 months** | Only useful as recent history; the money record behind each one is kept separately |
| **Bill reminders** | bill_reminders, saved_billers | Until removed by the user or account closure. Reminders repeat every month, so none is ever "finished" (the 12-month rule for finished reminders had nothing to act on) | Purpose ends |
| **Assistant quality figures** (intent, language, outcome; never the words) | assistant_events | **12 months** | Statistics (s.24(2)); no words or audio are stored |
| **Feature-use counts** (which area was opened, per day; decision 11) | feature_use | **12 months**, and at account closure | Statistics for pricing; counts only, no amounts, names or words |
| **Spending corrections, DEMO statement lines** | insight_corrections, statement_lines (source demo) | Until account closure, then deleted (at once) | Only for the user's own insights. Money received from a provider is a money record (5 years) |
| **Sign-in codes** | sign_in_codes, staff_codes | **24 hours** (already single-use and short-lived) | No purpose after expiry |
| **Code-sending log** (rate limits) | sign_in_code_sends | **30 days** | Abuse limits only |
| **Sessions** (customer and staff) | sessions, staff_sessions | **90 days** after they end or expire | Security review of recent sign-ins |
| **Push subscriptions** | push_subscriptions | Until removed, or **90 days** unused | Purpose ends |
| **Duplicate-event guards** | automation_processed_events | **90 days** | Providers resend events within days, not months |
| **Rules and settings** | automation_rules, financial_accounts, feature_flags, service_notices, compliance_items, staff, agent_profiles, agent_networks, server_keys | While in use; on account closure rules and links stop, and their history is kept as money records | Needed to run the service |

**Voice:** no audio is ever stored by us. The words of a request aren't stored either (only the
quality figures above).

## Account closure (built)

Profile → **Close my account** (only on a phone signed in with its number). The screen lists what
happens, and the customer ticks "I understand this can't be undone" before the button works. The
server (`POST /auth/close-account`, `src/db/closure.ts`) then, in one transaction:

- refuses while a payment is still in progress (waiting for approval, with the provider or
  unknown), so no payment is left without anyone to tell;
- signs out every phone, stops all automatic-transfer rules, disconnects linked accounts, ends
  open link requests, and removes business staff access;
- deletes alerts, push subscriptions, saved bills and reminders, spending corrections and DEMO
  statement lines at once (the 30 days allowed above aren't needed);
- keeps money, identity, fraud, complaint and audit records. Money received (statement lines
  from the provider) is a money record, so it is kept with them;
- writes one `account_closed` line to the staff audit trail, with counts only.

Nothing is sent to a provider: the customer's mobile money and bank accounts stay open with
them. Signing in again with the same number starts a new, empty account; the closed one can't be
reopened. Staff see "account closed" next to the customer in support and review screens. Five
years after closing, the daily job removes the name and phone number; the records stay, linked to
an id that no longer says who it was. Deleting the money records themselves after 5 years is not
built yet (the earliest any could be due is 2031).

## Clean-up job (built)

`src/db/retention.ts` runs when the server starts and then every 24 hours (`VF_RETENTION=off`
turns it off). In one transaction it deletes:

| Table | Deleted when |
|---|---|
| sign_in_codes, staff_codes | expired more than 24 hours ago |
| sign_in_code_sends | older than 30 days |
| sessions, staff_sessions | signed out or expired more than 90 days ago |
| push_subscriptions | phone hasn't opened the app for 90 days |
| automation_processed_events | older than 90 days |
| notifications, assistant_events, feature_use | older than 12 months |
| users (name and phone number only) | account closed more than 5 years ago |

It writes one `retention_cleanup` line to the staff audit trail with counts only (no phone
numbers, names or ids). Nothing in the 5-year groups is deleted, and no other table refers to the
rows it deletes. Push subscriptions also go at once when the push service says the phone is gone.
Not yet automatic: deleting money, fraud and complaint records after 5 years (the earliest are
due in 2031).
