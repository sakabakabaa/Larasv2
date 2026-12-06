# Cutover: Laras v2 on https://laraslernen.com

v2 runs today at `https://v2.laraslernen.com`; v1 owns `https://laraslernen.com` (same VPS, shared Traefik).
Cutover makes v2 answer on the apex. v1 is not touched and keeps running, so rollback is fast.

## How it works
- v1's apex router has Traefik `priority=1`; v2's router uses the default (rule length), so once v2's router also lists
  `Host(laraslernen.com)` it wins the apex. `www.` keeps redirecting to the apex through v1's middleware.
- `v2.laraslernen.com` keeps working (existing links, rollback checks).
- The change is two files on branch **`cutover/apex-domain`** (`deploy/vps/docker-compose.yml`, `deploy/vps/provision.sh`) plus
  `APP_URL` / `APP_BASE_URL` in `/opt/laras-v2/.env.app` (done by `cutover.sh`). Nothing is live until that branch is merged to `main`.
- Users sign in again on the new origin (tokens are per-origin). Announce it.

## Before the day (owner = who must act)
| # | Item | Owner | Status |
|---|------|-------|--------|
| 1 | **Outgoing email**: set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` in `/opt/laras-v2/.env.app`, then `docker compose up -d app`. Hostinger: `smtp.hostinger.com`, 465, a mailbox such as `no-reply@laraslernen.com`. SPF already includes Hostinger. Test: use "Forgot password" on a test account. Without this, password reset and recovery-email verification silently do nothing. | user (mailbox password) | open |
| 2 | **Off-site backup**: backups only exist on this VPS today. `rclone` has a `gdrive:` remote with an empty token. Run `rclone config reconnect gdrive:` (browser login), then create a crypt remote named `laras-offsite` over it, then `cp deploy/vps/backup-offsite.sh /opt/laras-v2/` and add `30 20 * * * root /opt/laras-v2/backup-offsite.sh >> /var/log/laras-v2-backup.log 2>&1` to `/etc/cron.d/laras-v2`. Save the crypt passwords somewhere other than this VPS: without them the copy cannot be restored. | user (OAuth login, passwords) | open |
| 3 | Decisions: see "Open decisions" below | user | open |
| 4 | Delete test data (`[TEST]` users, course, live session, files) | done at the end of testing | see below |

## The day
1. `ssh root@31.97.48.26 /opt/laras-v2/repo/deploy/vps/cutover.sh` (read-only preflight: DNS, mailer, fresh backup, health).
2. Merge `cutover/apex-domain` into `main` and push (GitHub CI must be green).
3. `ssh root@31.97.48.26 /opt/laras-v2/repo/deploy/vps/cutover.sh --go`: backup, env switch, deploy, wait for apex health.
4. Smoke test on `https://laraslernen.com`: sign in as lecturer and student, open a course, open a file preview, open a live class, send a password reset.
5. Tell users to sign in again.

## Rollback (about 2 minutes)
`ssh root@31.97.48.26 /opt/laras-v2/repo/deploy/vps/rollback-cutover.sh` restores the old env, redeploys the pre-cutover commit, and v1 serves the apex again.
Then revert the merge commit on `main` so the next deploy does not re-apply it. Data written to v2 meanwhile stays in v2's database.

## Open decisions (defaults proposed, not applied)
- **Admin impersonation**: today an admin can start impersonation of any account, including deactivated ones, without a step-up or reason. Proposed: require a reason and re-authentication, block deactivated accounts, keep the audit log.
- **Live-session results after release**: today a released live session returns 409 for further grading. Proposed: allow a lecturer "Koreksi nilai" unlock that re-opens grading and re-publishes with an audit entry.
- **Admin read-only access** to course content: proposed read-only everywhere except user and system settings.

## Verified on production (2026-12-06)
Student file visibility (lecturer-only files are 404 for students, list payload has no extracted text, storage path or checksum), non-ASCII file names download correctly, student live class on a phone, student Nilai page and report-card print, CI green with retry for the Node V8 crash.
