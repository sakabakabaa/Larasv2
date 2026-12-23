# Laras v2 on the shared VPS (v2.laraslernen.com)

Live since 2026-11-29. Host `31.97.48.26` (hostname mangaflow) also runs Laras v1, MangaFlow, its Supabase and other apps behind one Traefik. Laras v2 is a separate, isolated stack in `/opt/laras-v2`.

## What runs

| Container | Image | Role |
|---|---|---|
| `laras-v2-app-1` | built from this repo (`Dockerfile`) | The app on port 3000, routed by Traefik for `Host(v2.laraslernen.com)` with a Let's Encrypt certificate |
| `laras-v2-db-1` | `supabase/postgres:17.6.1.136` | Own Postgres. Database `laras` (role `laras_app`) for the app, database `postgres` only holds the Storage schema |
| `laras-v2-storage-1` | `supabase/storage-api:v1.60.4` | Own Storage API, file backend on `/opt/laras-v2/volumes/storage`, private bucket `larasv2-files` |
| `laras-v2-gateway-1` | `nginx:stable-alpine` | Strips the `/storage/v1` prefix so the Supabase client works against a bare Storage API |

Isolation: nothing is shared with the MangaFlow Supabase, so the Laras service key cannot read other apps' buckets. DB and Storage sit on an internal-only Docker network and publish no ports. Only the app joins the `laras-v2-edge` network that Traefik routes to. Memory caps: db 1 GB, storage 512 MB, app 1 GB.

## Files

`deploy/vps/` in this repo holds `docker-compose.yml`, `gateway.conf`, `provision.sh`, `backup.sh`, `watchdog.sh`. On the host:
- `/opt/laras-v2/.env` (database and Storage keys) and `.env.app` (app settings), both mode 600, generated on the host by `provision.sh`. Secrets are never in git or in chat.
- `/opt/laras-v2/src/` is the code snapshot the image is built from.

## Deploy an update

Production only ever builds code from GitHub. Nothing is copied to the server by hand.

1. Commit and push to `main` on GitHub (`sakabakabaa/Larasv2`).
2. On the server run `/opt/laras-v2/deploy.sh` (it updates itself and `watchdog.sh` from `deploy/vps/`).

```bash
ssh root@31.97.48.26 /opt/laras-v2/deploy.sh            # deploys origin/main
ssh root@31.97.48.26 /opt/laras-v2/deploy.sh <sha>      # pin a commit, or roll back to one
```

The script fetches with a dedicated read-only deploy key (`/root/.ssh/laras_v2_deploy`), exports the exact commit into `src/`, and builds the image beside the running one, so a failed build changes nothing. When the change includes a new `drizzle/` file it first writes a database dump to `/opt/laras-v2/pre-migration/` (this host only, newest 3 kept). It then switches over and waits for the app's own `/api/health`. If the app is not healthy, it puts back the previous image and compose files, and exits with an error. The deployed commit is recorded in `.deployed-sha` and `deploy.log`.

One-time setup: add the public key from `/root/.ssh/laras_v2_deploy.pub` to the GitHub repo under Settings, Deploy keys, with write access left off.

Migrations run at start and are not undone by going back, so the previous version must still work with the new structure: add columns, tables and indexes in one release, and drop or rename in a later one. Go back by hand with `deploy.sh <previous sha>`, or restore a dump as below.

## Lesson media (imported v1 videos)

The v1 import (stage 5) keeps the lesson videos as `video` elements pointing at `/media/lessons/<id>/<id>.mp4`, the same path v1 used. The app serves that path to signed-in users from `LESSON_MEDIA_DIR` (`/srv/lesson-media` in the container, mounted read-only from `/opt/laras-v2/volumes/lesson-media` on the host, see `docker-compose.yml`). Without files in that directory (or without the variable) the route answers 404 and the video does not play; nothing else breaks. Only media file types are served, with Range support, private cache headers, no listing.

Copy the files from the v1 server's public directory, keeping the `<id>/<file>` layout (run on the Laras host, adjust the v1 path; add `--dry-run` first):

```bash
mkdir -p /opt/laras-v2/volumes/lesson-media
rsync -a --chmod=D755,F644 <v1-host>:<v1 app>/public/media/lessons/ /opt/laras-v2/volumes/lesson-media/
cd /opt/laras-v2 && docker compose up -d app    # picks up the volume mount; the files themselves need no restart
```

Check one file: signed in, open `https://v2.laraslernen.com/media/lessons/<id>/<id>.mp4`; signed out it must answer 401.

## Backups

The nightly `backup.sh` in `/etc/cron.d/laras-v2` (03:10 WIB) was turned off on 2026-12-14 by the owner. When it runs, it makes a custom-format dump of `laras`, the Storage metadata schema, and a tarball of stored files, kept 7 days in `/opt/laras-v2/backups`. A restore into a scratch database was tested on 2026-11-29 (62 tables, 27 migrations). **These are on the same disk. Copy them off the host before relying on them.**

Restore: `pg_restore -U supabase_admin -d <empty db> --no-owner <dump>` inside `laras-v2-db-1`.

## Watchdog and health

`/etc/cron.d/laras-v2` also runs `watchdog.sh` every 5 minutes and restarts the app if Docker marks it unhealthy, except while a deploy is running. Health: `https://v2.laraslernen.com/api/health`. Point an external uptime monitor at it too.

## First admin

The public first-run "claim workspace" screen is disabled in production (`ALLOW_PUBLIC_BOOTSTRAP` must be `true` to re-enable it; do not). Create the first admin on the host:

```bash
cd /opt/laras-v2 && docker compose exec app npm run admin:create -- --email <email> --password '<12+ chars>'
```

## Not done yet

- Gemini key: AI features are off until a provider key is added in admin AI settings.
- Email transport: `server/mailer.ts` has no SMTP sender, so reset and verification emails are not delivered.
- Off-host backups, an external uptime monitor and alerting.
- Data from Laras v1 has not been imported.
