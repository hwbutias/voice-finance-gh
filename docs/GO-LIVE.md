# Going live: the real-mode server with Hubtel

Step by step, from "Hubtel keys arrived" to the first real payment between the team's own
phones. It builds on [DEPLOY-GHANA.md](DEPLOY-GHANA.md) (the server in Accra) and
[HUBTEL.md](HUBTEL.md) (how the Hubtel connection works). Run the commands as an administrator
over SSH.

> **First users: just the team, small amounts.** Only invited numbers can sign in. Nothing here
> replaces the licence (decision 1), the lawyer's review, or Hubtel's written confirmation that
> collect-then-pay-out is allowed. Those come first (step 0).

## 0. Before anything: what must be in hand

| What | From | Where it goes |
|---|---|---|
| Written confirmation that collect-then-pay-out is allowed (licence, agreement, refunds) | Hubtel and the lawyer | on file |
| Merchant account with Receive Money, Send Money, both status checks, wallet verification and SMS enabled | Hubtel | step 3 |
| API ID and API Key (Programmable keys > Payment keys) | Hubtel portal | step 3 |
| Collection and disbursement account numbers (Account IDs) | Hubtel portal | step 3 |
| SMS Client ID and Secret, and the approved sender name (at most 11 characters) | Hubtel | step 3 |
| The agreed fee the sender pays (e.g. `0`, `1%`, `1%+0.50`) | the agreement | step 3 |
| The server in Accra, set up to section 6 of DEPLOY-GHANA.md | hosting provider | step 1 |
| The site's https address (a domain pointing at the server) | domain registrar | step 2 |
| The invite list: the team's own mobile numbers | the team | step 3 |
| Written answers to the open questions in HUBTEL.md ("To ask Hubtel") | Hubtel | on file |

Keys are typed only into the server's settings file (step 3). Never paste them into a chat,
email, ticket or the repository.

## Your domain

The real site's address is your own domain (OWNER ACTION: choose and register it; a `.com.gh`
name is registered through a Ghanaian registrar). The guides write it as
`app.example.com.gh`. Once you have it, it goes in exactly these places on the server:

- `PUBLIC_URL=https://<domain>` in `/etc/voice-finance/env` (step 3): Hubtel sends payment
  results to `https://<domain>/api/hubtel/callback/receive` and `/send`.
- The first line of `/etc/caddy/Caddyfile` (step 4), so Caddy gets its certificate.
- The DNS `A` record for the domain, pointing at the server's public IP (the same IP you give
  Hubtel for its allow-list, step 2).
- The outside uptime check on `https://<domain>/healthz` (DEPLOY-GHANA §10).

This is the only public site: there is no public demo (the Render demo is suspended).

## 1. The server

Follow [DEPLOY-GHANA.md](DEPLOY-GHANA.md) sections 1 to 6 (server basics, Node.js, service,
HTTPS), with these differences for real mode:

- **Build the real-mode app** instead of the test site, in section 3 and every update (section 9):

  ```bash
  sudo -u voicefinance npm run build:live
  ```

- **Database:** a new, empty one. Never copy the test site's database: real mode refuses one
  that holds demo data.

## 2. The server's public address, for Hubtel's allow-list

Hubtel only answers requests from addresses on its allow-list (a 403 means "not on the list").

1. Find the server's public IPv4 address in the hosting provider's control panel.
2. Send it to Hubtel's Retail Systems Engineer and ask them to allow-list it for every API on the
   merchant account (payments, status checks, wallet verification, SMS).
3. Wait for their written "done" before step 5.

## 3. Settings

Edit `/etc/voice-finance/env` (owner root, group voicefinance, mode 640: see DEPLOY-GHANA.md
section 4). The template is `.env.example` in the repository. Real mode needs:

```ini
NODE_ENV=production
PORT=10000
VF_MODE=live
VF_DB=/var/lib/voice-finance/live.db
PUBLIC_URL=https://app.example.com.gh
# The team's own numbers, comma-separated. Nobody else can sign in.
VF_INVITED_PHONES=
VAPID_PUBLIC_KEY=
VAPID_PRIVATE_KEY=
VF_BACKUP_DIR=/var/backups/voice-finance
VF_BACKUP_KEY=
VF_BACKUP_HOUR=1
VF_BACKUP_KEEP=30
# Off-site copy, for a host with no lasting disk (e.g. Render's free plan): an encrypted copy on a
# PRIVATE GitHub repository, restored at start when the database file is missing (uses VF_BACKUP_KEY)
VF_OFFSITE_GITHUB_REPO=
VF_OFFSITE_GITHUB_TOKEN=
VF_OFFSITE_MINUTES=10
# The team's phones for server alerts (timed jobs that fail), comma-separated.
VF_ALERT_PHONES=
# Hubtel payments
HUBTEL_API_ID=
HUBTEL_API_KEY=
HUBTEL_COLLECTION_ACCOUNT=
HUBTEL_DISBURSEMENT_ACCOUNT=
HUBTEL_FEE=
# Hubtel SMS
HUBTEL_SMS_CLIENT_ID=
HUBTEL_SMS_CLIENT_SECRET=
HUBTEL_SMS_FROM=
# Or Arkesel SMS (used when Hubtel SMS is empty): the API key and your approved sender ID (at most 11 characters)
ARKESEL_API_KEY=
ARKESEL_SENDER=
# Or the owner's own SMS phone (repository vf-sms-gateway; used when neither SMS service is set):
# a random pairing key of at least 32 characters, also entered in the phone app
VF_SMS_GATEWAY_TOKEN=
```

Notes:

- `SITE_PASSWORD` is optional in real mode (the invite list already limits who can sign in).
  If set, Hubtel's results still reach the server: the callback address is exempt.
- `KHAYA_API_KEY` (Twi speech) sends voice outside Ghana: leave it unset for real customers until
  the lawyer and the Bank of Ghana have cleared it (DEPLOY-GHANA.md checklist).
- `ABENA_API_KEY` (Abena AI's Ghanaian English and Twi voices) sends each spoken reply's text,
  including names and amounts, to Abena AI (Mobobi). Read Abena's privacy page and commercial
  terms, and ask where the text is processed, before using it with real customers.
- Leave `ANTHROPIC_API_KEY` unset: the assistant uses the free keyword rules (decision 5).

## 4. Let only Hubtel reach the callback address (Caddy)

The app already refuses callbacks from any address but Hubtel's (`18.202.122.131`). Blocking
them at the front door as well costs nothing. In `/etc/caddy/Caddyfile`:

```
app.example.com.gh {
	tls {
		protocols tls1.3
	}
	@not_hubtel {
		path /api/hubtel/callback/*
		not remote_ip 18.202.122.131
	}
	respond @not_hubtel 403
	reverse_proxy 127.0.0.1:10000
}
```

```bash
sudo systemctl reload caddy
```

Caddy passes the caller's real address to the app in `X-Forwarded-For` (and ignores one a caller
sends itself), which is what the app checks. If Hubtel gives a different or extra callback
address, add it here and in `HUBTEL_CALLBACK_IPS` (comma-separated).

## 5. Start it, and read what it says

```bash
sudo systemctl restart voice-finance
journalctl -u voice-finance -n 30
```

Real mode lists everything still missing and refuses to start until the list is empty:
for example `Hubtel payments are half set up: missing HUBTEL_API_KEY` or `Backups are required
with real money`. It names settings, never their values. When it starts, the log says
`Real-mode site on port 10000` and `Real mode: real providers and real money. No demo data.`

Then:

```bash
curl -sI https://app.example.com.gh/healthz          # HTTP/2 200
sudo -u voicefinance bash -c 'set -a; . /etc/voice-finance/env; node dist/src/server/backup-cli.js now'
sudo -u voicefinance bash -c 'set -a; . /etc/voice-finance/env; node dist/src/server/backup-cli.js check'
```

Then check the Hubtel connection itself. This moves no money: it looks up a reference that was
never used, on the collection and the disbursement account, with Hubtel's status checks.

```bash
sudo -u voicefinance bash -c 'set -a; . /etc/voice-finance/env; node dist/src/provider/hubtel-check-cli.js'
# and once, to see the approved sender name arrive on your own phone (one real SMS):
sudo -u voicefinance bash -c 'set -a; . /etc/voice-finance/env; node dist/src/provider/hubtel-check-cli.js --sms 024XXXXXXX'
```

Every line should say `OK`. What a `FAIL` means:

| It says | Do this |
|---|---|
| `refused the API ID and key (HTTP 401)` | Copy the API ID and key again from Hubtel's merchant dashboard (step 3). |
| `refused this server (HTTP 403)` | The server's IP isn't on Hubtel's allow-list yet (step 2). Hubtel turns away servers that aren't allow-listed before it looks at the keys (seen 18 Dec 2026), so once it's allow-listed, run the check again in case the keys are wrong too. |
| `Couldn't reach Hubtel` | The server can't reach the internet, or Hubtel is down; try again later. |
| `Unexpected answer ... Check the account number` | Ask Hubtel to confirm the collection and disbursement account numbers. |
| `Hubtel SMS ... status` | The SMS Client ID/Secret is wrong, or the sender name isn't approved yet. |

## 6. The first real payment (two of the team's own phones, GH₵1)

Do this together, with both phones in hand and Hubtel's merchant dashboard open.

1. **Sign in** on phone A with its invited number. The code must arrive **by SMS** within a
   minute; it never shows on screen. (No SMS: check the sender name approval and SMS credit.)
2. **Connect phone A's wallet** (Accounts > Add an account, its own number). The app should say
   "Number found" with the network.
3. **Send GH₵1 to phone B** by typing "Send 1 cedi to 0XX XXX XXXX". Check the name the app
   shows is phone B's registered name, and the fee is the agreed fee.
4. **Confirm.** Phone A gets the network's own prompt for the total. Approve it with the PIN on
   the phone's prompt (never in the app).
5. Tap **I've approved it**. The app should pay out and then track it. Tap **Check status with
   provider** until it says **Done**. Phone B should get the money and the network's SMS.
6. **Check Hubtel's dashboard:** one collection (the total) and one payout (GH₵1), with our
   references (starting `vfc` and `vfp`).
7. **Check nothing needs the team:**

   ```bash
   cd /srv/voice-finance/app
   sudo -u voicefinance bash -c 'set -a; . /etc/voice-finance/env; npm run -s hubtel:review'   # "Nothing to review."
   ```

8. **Try a decline:** start another GH₵1 and **decline** on phone A's prompt. Hubtel sends its
   result to the server (code 2001); tapping **I've approved it** must then say it wasn't
   approved, and nothing may reach phone B. (If Hubtel's result hasn't arrived, the app keeps
   waiting: tap **Cancel**.) Run the review (step 6.7) again: it checks with Hubtel that the
   cancelled payment wasn't collected after all.

Write down what happened at each step (time, amounts, references). Any surprise: stop, and
don't send more until it's understood.

## 7. Every day while real money moves

The server does part of this itself: a payment still waiting for approval after five minutes is
checked with Hubtel every minute (for up to a day), and Hubtel's approval callback starts a check
at once, so a payment the sender approved is paid out even if they closed the app. Hubtel's status
check decides; the callback only says "check now".

The daily review runs by itself at 07:00 with a timer:

`/etc/systemd/system/voice-finance-hubtel-review.service`:

```ini
[Unit]
Description=Daily Hubtel review (payments the team must handle)
OnFailure=voice-finance-alert@%N.service

[Service]
Type=oneshot
User=voicefinance
WorkingDirectory=/srv/voice-finance/app
EnvironmentFile=/etc/voice-finance/env
ExecStart=/usr/bin/node dist/src/provider/hubtel-review-cli.js
```

`/etc/systemd/system/voice-finance-hubtel-review.timer`:

```ini
[Unit]
Description=Daily Hubtel review, 07:00 Ghana time

[Timer]
OnCalendar=*-*-* 07:00:00
Persistent=true

[Install]
WantedBy=timers.target
```

```bash
sudo systemctl daemon-reload && sudo systemctl enable --now voice-finance-hubtel-review.timer
journalctl -u voice-finance-hubtel-review -n 50     # this morning's review
```

It never refunds or changes anything itself: the team decides. Its exit code says what happened:

| Code | Meaning | Do |
|---|---|---|
| 0 | Nothing to do | Nothing. |
| 2 | Payments need the team (lists in the log) | Handle each one today (below), then run it again by hand to confirm it's clean. |
| 3 | Some payments couldn't be checked with Hubtel (Hubtel unreachable, or the server not allow-listed) | Run `npm run hubtel:check`; once it passes, run the review again. |
| 1 | The review itself failed (a crash: no database, unreadable settings) | Read the log; fix; run it again. |

**Alerts.** Any code but 0 counts as a failure, and systemd then texts the team
(`VF_ALERT_PHONES`) with Hubtel SMS: the job, what the code means, and where to look. Never
customer data. The same alert covers the restore drill and the off-site copy (DEPLOY-GHANA §7, §8).

`/etc/systemd/system/voice-finance-alert@.service`:

```ini
[Unit]
Description=Text the team that %i failed

[Service]
Type=oneshot
User=voicefinance
WorkingDirectory=/srv/voice-finance/app
EnvironmentFile=/etc/voice-finance/env
ExecStart=/usr/bin/node dist/src/server/alert-cli.js %i
```

```bash
sudo systemctl daemon-reload
# Test the alert once (sends one real SMS to VF_ALERT_PHONES):
sudo systemctl start voice-finance-alert@voice-finance-hubtel-review.service
journalctl -u voice-finance-alert@voice-finance-hubtel-review.service -n 20
```

If an alert can't be sent (no phones set, SMS settings incomplete, Hubtel refused it), the alert
job fails too: `systemctl --failed` lists it, and the reason is in its log. That's why the
outside uptime check (DEPLOY-GHANA §10) should also watch the server: alerts need the server and
Hubtel SMS to be up.

**Recovery.**

- *A missed run* (server off at 07:00): `Persistent=true` runs it at the next start. Check with
  `systemctl list-timers voice-finance-hubtel-review.timer`.
- *Run it by hand:* `sudo systemctl start voice-finance-hubtel-review.service`, then read the log.
- *Clear the failed mark* once handled: `sudo systemctl reset-failed voice-finance-hubtel-review.service`.
- *The timer stopped:* `sudo systemctl enable --now voice-finance-hubtel-review.timer`.
- *Hubtel down for a day or more:* payments waiting for approval over a day are no longer
  checked automatically; the review lists them (code 2). Check each in Hubtel's dashboard.

- `npm run -s hubtel:review` (as in step 6.7) every morning, or read the timer's output above. It first asks Hubtel about payments
  that ended in the app without a payout in the last 14 days (cancelled, declined, expired), in
  case one was collected anyway. Each payment listed had the sender's money collected but the
  payout refused, unclear, for a different amount, or after the payment had ended. Look up both
  references in Hubtel's dashboard; complete the payout or return the money, and record what was
  done. Never re-send from the app. It also lists payments still waiting for approval after a
  day (the server stops checking those) and callbacks from Hubtel that match no payment here
  (ask Hubtel about each).
- Keep the disbursement account funded (a payout refused with code 4075 means it ran short).
- The outside uptime check on `/healthz` (DEPLOY-GHANA.md section 10).
- The weekly restore drill (DEPLOY-GHANA.md section 8).

## 8. If something goes wrong

- **Stop new payments at once:** `sudo systemctl stop voice-finance`. Payments already started
  stay recorded; nothing is lost. Hubtel still holds its side.
- **Hubtel says 401:** wrong key, or the account number doesn't match the key. **403:** this
  server isn't on the allow-list, or the network isn't enabled. **4075:** the disbursement
  account is short. (Full list: HUBTEL.md and the companion in `docs/hubtel/`.)
- **A keys leak (or might have):** ask Hubtel to revoke and reissue them, put the new ones in the
  settings file, restart.
