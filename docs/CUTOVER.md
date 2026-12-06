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
| 1 | **Outgoing email**: done 2026-12-06. v2 reuses v1's Hostinger SMTP account (`smtp.hostinger.com:465`, from `noreply@laraslernen.com`), copied into `/opt/laras-v2/.env.app` (`SMTP_*`, `MAIL_FROM`; previous file kept as `.env.app.pre-smtp`). SMTP login verified from the app container. Do one real "Forgot password" test on the day. | - | done |
| 2 | **Off-site backup**: deferred by the owner. Backups exist only on this VPS (nightly, 7 days). When wanted: `rclone config reconnect gdrive:` (browser login), create a crypt remote `laras-offsite`, install `deploy/vps/backup-offsite.sh` in cron. Keep the crypt passwords outside this VPS. The preflight only warns about this. | owner | deferred |
| 3 | Policy decisions | owner | resolved (below) |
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

## Decisions (resolved 2026-12-06)
- **Admin rules** (impersonation, read-only access): unchanged from today.
- **Live sessions after release**: grading stays locked (409 "already released"). Corrections after release go through the gradebook change set (audited), not by re-opening the session.

## Verified on production (2026-12-06)
Student file visibility (lecturer-only files are 404 for students, list payload has no extracted text, storage path or checksum), non-ASCII file names download correctly, student live class on a phone, student Nilai page and report-card print, CI green with retry for the Node V8 crash.
