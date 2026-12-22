# Setting up the server in Ghana (decision 8)

Step by step, for the managed server rented from a provider in an Accra data centre. Written for
Ubuntu 24.04 LTS; run the commands as an administrator over SSH.

> **Real mode:** for the real-mode server with Hubtel, follow this guide to section 6 together
> with [GO-LIVE.md](GO-LIVE.md), which lists the differences and the first real payment.
>
> **Where the app stands.** This guide gets the server, encryption, HTTPS and backups ready. The
> app is still the prototype: providers are simulated (MTN's sandbox only), sign-in codes are
> shown on screen, and the site is behind a shared password. **Real customers wait** for the
> Bank of Ghana licence (decision 1), real provider connections (decision 2), the SMS service
> (decision 6), Bank of Ghana approval where the Cyber and Information Security Directive asks for
> it, and the lawyer's review. Until then, use this server with test money and test people only.

## 1. What to rent

| Item | Size to start with | Why |
|---|---|---|
| App server (virtual or dedicated) in a Tier III Accra data centre | 2 vCPU, 4 GB memory, 80 GB SSD, Ubuntu 24.04 LTS, a fixed public IP | The app is one Node.js server and one database file; this is plenty for a pilot |
| Backup storage at a **second site in Ghana** | 100 GB, reachable from the app server over SSH (SFTP) | Backups must survive the loss of the first site and stay in Ghana |
| A domain name | e.g. `app.example.com.gh` | HTTPS certificate |

Ask the provider for the items in `docs/DECISIONS-NEEDED.md` (decision 8): certificates, the
second site, our own encryption keys, and the contract terms the directive requires (s.84: audits
by us and the Bank of Ghana, leaving with all data, certified deletion).

## 2. Server basics

```bash
# A user for the app (no login), and the folders it uses.
sudo adduser --system --group --home /srv/voice-finance voicefinance
sudo mkdir -p /var/lib/voice-finance /var/backups/voice-finance /etc/voice-finance
sudo chown voicefinance:voicefinance /var/lib/voice-finance /var/backups/voice-finance
sudo chmod 700 /var/lib/voice-finance /var/backups/voice-finance

# Only SSH and the web are open.
sudo ufw allow OpenSSH && sudo ufw allow 80/tcp && sudo ufw allow 443/tcp && sudo ufw enable

# Security updates install themselves.
sudo apt-get update && sudo apt-get install -y unattended-upgrades git rsync
sudo dpkg-reconfigure -plow unattended-upgrades
```

In `/etc/ssh/sshd_config`, set `PasswordAuthentication no` and `PermitRootLogin no` (sign in
with SSH keys only), then `sudo systemctl reload ssh`.

**Full-disk encryption:** ask the provider to give you an encrypted disk with the key held by
you (CISD s.88(6): data at rest encrypted, keys controlled by us). The backups below are
encrypted by the app itself either way.

## 3. Node.js 22 and the app

```bash
# Node.js 22 LTS from NodeSource (check https://github.com/nodesource/distributions for the current steps).
curl -fsSL https://deb.nodesource.com/setup_22.x -o /tmp/nodesource_setup.sh
sudo bash /tmp/nodesource_setup.sh && sudo apt-get install -y nodejs
node --version   # v22.x

# The app (the repository is private: add a read-only deploy key on GitHub first).
sudo -u voicefinance git clone git@github.com:hwbutias/voice-finance-gh.git /srv/voice-finance/app
cd /srv/voice-finance/app
sudo -u voicefinance npm ci
sudo -u voicefinance npm run build:site
```

## 4. Settings and secrets

Create `/etc/voice-finance/env` (owner root, group voicefinance, mode 640). It holds secrets:
never commit it, never send it by chat or email.

```ini
# Comments go on their own lines: systemd doesn't allow them after a value.
NODE_ENV=production
PORT=10000
# At least 12 characters; shared with testers only.
SITE_PASSWORD=
VF_DB=/var/lib/voice-finance/site.db
PUBLIC_URL=https://app.example.com.gh
# Push identity: keep the same values across restarts.
VAPID_PUBLIC_KEY=
VAPID_PRIVATE_KEY=
VF_BACKUP_DIR=/var/backups/voice-finance
# See "The backup key" below.
VF_BACKUP_KEY=
# 01:00 Ghana time; the newest 30 are kept on this server.
VF_BACKUP_HOUR=1
VF_BACKUP_KEEP=30
# Off-site copy, for a host with no lasting disk (e.g. Render's free plan): an encrypted copy on a
# PRIVATE GitHub repository, restored at start when the database file is missing (uses VF_BACKUP_KEY)
VF_OFFSITE_GITHUB_REPO=
VF_OFFSITE_GITHUB_TOKEN=
VF_OFFSITE_MINUTES=10
# Optional: MOMO_COLLECTION_KEY, MOMO_DISBURSEMENT_KEY (MTN sandbox), KHAYA_API_KEY (Twi speech;
# see the cross-border note under decision 8 before using it with real customers), ABENA_API_KEY
# (Abena AI's Ghanaian English and Twi voices for spoken replies; uses prepaid Abena credits).
```

```bash
sudo chown root:voicefinance /etc/voice-finance/env && sudo chmod 640 /etc/voice-finance/env
```

**The backup key.** Make it on the server and keep it in a password manager that at least two
trusted people can open:

```bash
cd /srv/voice-finance/app && node dist/src/server/backup-cli.js key
```

Put it in `VF_BACKUP_KEY`. Without it no backup can ever be opened, so losing it means losing the
backups. Never store it on the backup site. The app logs only a short fingerprint of the key
(e.g. `adaa02bb`) so you can tell which key made which backups.

## 5. Run it as a service

`/etc/systemd/system/voice-finance.service`:

```ini
[Unit]
Description=Voice finance app
After=network-online.target

[Service]
User=voicefinance
WorkingDirectory=/srv/voice-finance/app
EnvironmentFile=/etc/voice-finance/env
ExecStart=/usr/bin/node dist/src/server/site.js
Restart=always
RestartSec=5
# Hardening
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
ReadWritePaths=/var/lib/voice-finance /var/backups/voice-finance

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload && sudo systemctl enable --now voice-finance
journalctl -u voice-finance -n 20   # look for "Backups: daily at 01:00 Ghana time ... (key xxxxxxxx)"
```

If `VF_BACKUP_DIR` is set without a valid key, the app refuses to start, so a server never runs
quietly without backups.

## 6. HTTPS with TLS 1.3 (Caddy)

The directive asks for TLS 1.3 or higher for data in transit (s.88(5)). Caddy gets and renews the
certificate by itself.

```bash
sudo apt-get install -y caddy
```

`/etc/caddy/Caddyfile`:

```
app.example.com.gh {
	tls {
		protocols tls1.3
	}
	reverse_proxy 127.0.0.1:10000
}
```

```bash
sudo systemctl reload caddy
curl -sI https://app.example.com.gh/healthz   # HTTP/2 200
```

TLS 1.3 works on Android phones with Chrome from 2018 onwards; very old browsers can't connect.

## 7. Backups to the second site

The app writes an encrypted backup every night at 01:00 into `/var/backups/voice-finance`
(`vf-YYYYMMDDTHHMMSSZ.vfbak`, readable only by the app user) and keeps the newest 30. Each run is
recorded in the staff audit trail, and **Admin → System health → Backups** shows "Up to date",
"Needs a look" or "None yet". A failure is also logged as `BACKUP FAILED`.

Copy them to the second site every night after that. With an SSH key for the backup account at
the second site (`backup@backup.example.gh` here):

`/etc/systemd/system/voice-finance-offsite.service`:

```ini
[Unit]
Description=Copy encrypted backups to the second site
OnFailure=voice-finance-alert@%N.service

[Service]
Type=oneshot
User=voicefinance
ExecStart=/usr/bin/rsync -a --ignore-existing /var/backups/voice-finance/ backup@backup.example.gh:voice-finance/
```

`/etc/systemd/system/voice-finance-offsite.timer`:

```ini
[Unit]
Description=Nightly off-site copy

[Timer]
OnCalendar=*-*-* 01:30:00
Persistent=true

[Install]
WantedBy=timers.target
```

```bash
sudo systemctl daemon-reload && sudo systemctl enable --now voice-finance-offsite.timer
```

`--ignore-existing` never overwrites a copy at the second site, so a problem on the app server
can't damage the backups already there. At the second site, keep at least 90 days (for example
a daily `find ~/voice-finance -name 'vf-*.vfbak' -mtime +90 -delete`). The files are encrypted;
the second site never sees the key.

## 8. Restore drills

**Every week, automatically** (open the newest backup, check it, delete the copy):

`/etc/systemd/system/voice-finance-restore-check.service`:

```ini
[Unit]
Description=Weekly restore drill
OnFailure=voice-finance-alert@%N.service

[Service]
Type=oneshot
User=voicefinance
WorkingDirectory=/srv/voice-finance/app
EnvironmentFile=/etc/voice-finance/env
ExecStart=/usr/bin/node dist/src/server/backup-cli.js check
```

with a timer like the one above and `OnCalendar=Sun *-*-* 03:00:00`. Read the result with
`journalctl -u voice-finance-restore-check`: "Restore drill passed: … integrity ok, schema N of N".

**At least once a year, in full** (CISD s.124(2) and Annexure H: disaster recovery tested at
least annually, results documented): on a spare server at the second site, install the app as
above, copy one backup from the second site, and restore it:

```bash
VF_BACKUP_KEY=... node dist/src/server/backup-cli.js restore vf-20261218T010000Z.vfbak /var/lib/voice-finance/site.db
```

Start the app, sign in as a test user, check the data, and write down how long it took (your
recovery time). Keep the write-up for the auditors.

**Restoring for real:** stop the app (`sudo systemctl stop voice-finance`), move the old
database aside (`site.db`, `site.db-wal`, `site.db-shm`), restore into `VF_DB` as above, start
the app. The app refuses to restore over an existing file, so nothing is overwritten by mistake.

## 9. Updating the app

```bash
cd /srv/voice-finance/app
sudo -u voicefinance bash -c 'set -a; . /etc/voice-finance/env; node dist/src/server/backup-cli.js now'   # a backup first
sudo -u voicefinance git pull
sudo -u voicefinance npm ci
sudo -u voicefinance npm run build:site
sudo systemctl restart voice-finance
curl -sI https://app.example.com.gh/healthz
```

Database changes apply themselves on start. If an update goes wrong, restore the backup taken
just before it (section 8).

## 10. Watching it

- An outside uptime check on `https://app.example.com.gh/healthz` every minute, ideally from
  inside Ghana, that texts or emails someone when it fails.
- `journalctl -u voice-finance` for the app's log (no customer data is written there).
- **Admin → System health**: database, backups, providers, open support cases.

## Before real customers: checklist (CISD 2026)

- [ ] Bank of Ghana licence (decision 1) and its approval for the hosting, where the directive asks
      (s.82(5)); board approval and a written cloud/hosting policy covering data sovereignty (s.82).
- [ ] Provider contract with audit, exit and certified-deletion terms (s.84); due diligence on file,
      repeated at least every two years (s.83).
- [ ] Disk encryption with keys we hold; backup key in a password manager with two keyholders.
- [ ] TLS 1.3 only (section 6); security headers already set by the app.
- [ ] Off-site copies running nightly; weekly restore drill passing; yearly full restore documented.
- [ ] Central logging and monitoring (SIEM) as the directive expects (s.87); incident response plan.
- [ ] The lawyer's view on Twi speech sent to Khaya (processing outside Ghana) and Bank of Ghana
      approval for that cross-border transfer, or Twi speech switched off for real customers.
- [ ] The prototype parts replaced: real sign-in codes by SMS (decision 6), real providers, no
      shared site password.
