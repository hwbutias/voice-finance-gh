# Server files for the Accra server

Ready-to-copy copies of the files in [docs/DEPLOY-GHANA.md](../docs/DEPLOY-GHANA.md) and
[docs/GO-LIVE.md](../docs/GO-LIVE.md). A test (`tests/deploy-files.test.ts`) keeps each one
identical to the guide, so follow the guide and copy from here.

| File | Goes to | Guide |
|---|---|---|
| `voice-finance.service` | `/etc/systemd/system/` | DEPLOY-GHANA §5 |
| `Caddyfile` (real mode: HTTPS, TLS 1.3, only Hubtel may call the callback) | `/etc/caddy/Caddyfile` | GO-LIVE §4 |
| `voice-finance.env.example` (names only, no values) | `/etc/voice-finance/env` (root:voicefinance, 640) | GO-LIVE §3 |
| `voice-finance-offsite.service`, `.timer` | `/etc/systemd/system/` | DEPLOY-GHANA §7 |
| `voice-finance-restore-check.service` | `/etc/systemd/system/` | DEPLOY-GHANA §8 |
| `voice-finance-hubtel-review.service`, `.timer` | `/etc/systemd/system/` | GO-LIVE §7 |
| `voice-finance-alert@.service` (texts the team when a timed job fails) | `/etc/systemd/system/` | GO-LIVE §7 |

Replace `app.example.com.gh` with the real domain. Secrets go only into `/etc/voice-finance/env`
on the server, never into this repository.
