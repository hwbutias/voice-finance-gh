# Security review (December 2026)

An internal review of the whole codebase, done before any real provider or customer is
connected. It is **not** the independent security assessment or penetration test the PRD
requires before launch (§44, §46). It makes that work cheaper by fixing what could be found
now and listing what needs a decision.

## Scope and method

The review covered:
- customer and staff sign-in;
- every API route and whose data it reaches;
- the money path (prepare, confirm, authorise, submit);
- the admin portal's roles;
- the database queries;
- browser storage;
- the built web pages;
- the dependencies.

It was done by reading the code, writing tests for each fix (`tests/security-review.test.ts`),
running the built app and admin portal in a browser, and running `npm audit`.

## What was found sound

- **Credentials.**
  - No endpoint accepts a PIN, password or provider credential. Approval happens on the provider's own prompt.
  - Admin case notes that look like a PIN or code are refused.
- **Codes and sessions.**
  - Stored only as SHA-256 hashes and compared in constant time.
  - Codes expire after 5 minutes and work once.
  - Customer sessions last 30 days and can be signed out per device. Staff sessions last 8 hours and are kept for the browser tab only.
- **Whose data a request reaches.** Every customer route that takes an ID loads it together
  with the signed-in user (payments, accounts, account links, rules, saved billers,
  notifications, insights). Business records are limited to the business, and staff roles
  limit what each member may do. A customer token never opens the admin API, and a staff
  token never opens the customer API.
- **Admin roles.** Each route needs a named permission, and refusals are audited.
- **Audit and security records.** Append-only (database triggers refuse changes and deletes).
- **Database.** Every query passes values separately. The two statements assembled from
  pieces use fixed text only. Tables are STRICT with CHECK constraints.
- **Browser.** No `innerHTML`, `eval` or similar anywhere; React escapes text. There are no
  cookies, so cross-site request forgery doesn't apply. The API sends `no-store` and `nosniff`.
- **Input.** Request bodies are capped at 16 KB and must be JSON. Bodies are checked with
  strict schemas, and URL IDs are limited to 100 letters, digits, `-` and `_`.
- **Payments.**
  - The amount and fee the user saw must match at confirm.
  - A scam warning must be acknowledged on the server.
  - A submitted payment is never sent again, and declines pause sending.
- **Development server.**
  - Refuses to start with `NODE_ENV=production` and listens only on 127.0.0.1.
  - The development token never reaches the browser (the dev proxy adds it).
- **Dependencies.** `npm audit` finds 0 known vulnerabilities.

## Fixed in this review

| # | Problem | Fix | Test |
|---|---|---|---|
| 1 | **Sign-in codes could be guessed without limit.** Asking for a new code reset the 5-try counter, so an attacker could keep guessing (5 tries every 30 seconds). | Wrong codes now count per phone number across all codes: 10 wrong in an hour pauses sign-in for that number for an hour. Sessions already signed in keep working. | ✅ |
| 2 | **Unlimited codes per number.** Once codes go by SMS, each costs money and can be abused (SMS pumping), or used to flood someone's phone. | At most 10 codes per number per day (migration 23 records each send). | ✅ |
| 3 | **Staff sign-in:** the same guessing gap (1). Also, asking twice quickly answered "wait" only for real staff emails, revealing who is staff. | Same per-person lock, counted from the audit trail. "Too soon" now gives the same answer as an unknown email, and the earlier code still works. | ✅ |
| 4 | **Two requests at once could send a payment twice.** Two "submit" (or "authorise") requests for the same payment arriving together both reached the provider before either was recorded. The simulated provider ignores the repeat; a real one might not. | The server lets one provider call per payment run at a time; the other gets "already being sent". The provider contract (`src/provider/types.ts`) now requires submit to be idempotent per payment. | ✅ (with a provider that doesn't protect itself) |
| 5 | **No Content-Security-Policy.** If a script were ever injected, it could load code or send data anywhere. | The built pages carry a policy allowing only the site's own scripts, styles and server. Checked in a browser: 9 customer screens, a full payment, and all 8 admin sections, with no blocked content. | ✅ (browser) |

## Open: needs a decision or the production setup

These can't be settled in code alone. Each should be closed before real customers.

1. **Identity provider.** Customer sign-in needs a real SMS provider. Staff need single sign-on
   with a second factor (the PRD leaves both open). Until then the development server shows codes on screen.
2. **Rate limits by network address**, at the edge (gateway or firewall). Fixes 1–3 limit per
   phone number or staff member. An attacker spreading requests over many numbers needs an
   address-based limit, which depends on the hosting (and on trusting the right proxy headers).
3. **Where the customer's session token is kept.** Today it's the browser's `localStorage`,
   which a successful script injection could read. Fix 5 makes that much harder. A native app
   should use the phone's secure storage; a web app could use an `HttpOnly` cookie, plus
   protection against cross-site requests.
4. **Hosting headers.** `Strict-Transport-Security`, and `frame-ancestors 'none'` (stops the
   admin portal being shown inside another site). A `<meta>` tag can't set these, so the host must send them.
5. **Database at rest.** SQLite is unencrypted. Production needs encrypted storage, backups,
   key management, and the retention periods the PRD leaves open.
6. **Secrets.** The optional `ANTHROPIC_API_KEY` and future provider keys belong in a secrets
   manager, not environment files.
7. **The development server must never be exposed.** It shows sign-in codes and accepts the
   development token. It refuses `NODE_ENV=production` and binds to 127.0.0.1, but deployment
   should build a separate production server without the `/dev` routes.
8. **Logging.** Unhandled errors are logged with their details on the server (never sent to
   the client). Production logging should be checked for personal data.
9. **Independent assessment.** A professional penetration test and code review (PRD §44, §46).

## Real mode with Hubtel (18 Dec 2026)

Checked: the Hubtel connection, its callbacks, the server finishing approved payments, the daily
review, settings and the production start-up.

| # | Finding | Result | Test |
|---|---|---|---|
| 6 | **Cancel during a payout.** "Cancel" and "report as scam" could mark a payment cancelled while the server (or a second tap) was paying it out: the money would move, the app would say cancelled, and the review skipped it. More likely once the server finishes approved payments by itself. | Fixed: cancel answers "being sent right now" while a send runs; a scam report is always kept but doesn't mark such a payment stopped. The daily review also flags any payout asked of Hubtel for a payment that ended in the app (`payout_after_end`). | ✅ `tests/api-payments.test.ts`, `tests/hubtel.test.ts` |
| 7 | **Approved, app closed.** A payment the sender approved stayed unpaid until they reopened the app, then could end as a refund case. | Fixed: Hubtel's callback starts a status check at once; approvals waiting over five minutes are checked every minute for a day. The status check decides. | ✅ |
| 8 | Callbacks | Accepted only from Hubtel's documented address (403 otherwise, checked on a running real-mode server), recorded as received, never decide anything; unknown references listed by the daily review. | ✅ |
| 9 | Secrets | No secret in the repository or its history (scanned); only `.env.example` is tracked, with names only; `hubtel:check` and the alerts print no keys; alert texts hold no customer data. | ✅ |
| 10 | Dependencies | `npm audit`: 0 vulnerabilities (all and production). | ✅ |
| 11 | Start-up gate | Real mode refuses to start and names what's missing (invite list, SMS, provider, backups, `PUBLIC_URL`, demo data, the real-mode app); with every setting it starts, `/healthz` answers 200, and features not live answer 503. | ✅ (run by hand) |

Open item 4 above is closed: the site sends `Strict-Transport-Security`,
`frame-ancestors 'none'`, `nosniff` and `no-referrer` itself (`src/server/site.ts`). Open item 1
is half closed: customer sign-in codes go by Hubtel SMS to invited numbers only (staff
sign-in is still off in real mode). Open item 2 (limits by network address) remains for the
server: in the pilot only invited numbers can get a code, which limits SMS abuse; add a
firewall or gateway limit before opening sign-up.
