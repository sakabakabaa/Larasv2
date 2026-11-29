# Deploying Larasv2

Single-instance deployment: one Node process, one PostgreSQL database, one private Supabase Storage bucket.

## What you need

| Item | Notes |
|---|---|
| PostgreSQL | Any Postgres 15+ (Supabase Postgres works). Set `DATABASE_URL`. |
| Supabase Storage | Private bucket (default name `larasv2-files`). Server-side keys only. |
| A reverse proxy or platform router | Terminates TLS and sets `X-Forwarded-For`. Set `TRUSTED_PROXY_COUNT` to the number of proxies in front of the app (default 1). |
| A domain with HTTPS | The app sets `Secure` cookies and HSTS, so plain http will not keep a session. |

## Environment variables

Copy `.env.example`. The server refuses to start in production if any of these are empty:

`DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET`, `AI_KEY_ENCRYPTION_SECRET`, `SUPPORT_HASH_KEY`, `SESSION_SECRET`, `RESEARCH_EXPORT_KEY`.

Generate each secret with `openssl rand -hex 32`. Keep them in your platform's secret store, never in git.

Also set:
- `APP_BASE_URL` (the public origin; used in reset and verification links).
- `PORT` (default 3000).
- `SHUTDOWN_TIMEOUT_MS` (default 25000): how long to wait for in-flight requests on deploy.
- `SEED_DB=false`. Never seed a production database.
- `GEMINI_API_KEY` only if AI features are used.
- `STORAGE_SIGNING_SECRET` (a stable 32-byte hex value). Without it the server invents a new one at each start, so signed file links stop working after a restart.
- **Email is not wired yet.** `server/mailer.ts` only logs "No production mailer configured; message not delivered". Password reset and verification emails are not sent until an SMTP or API transport is registered with `setMailer()`. Until then, admins issue staff reset links.

Rotating `AI_KEY_ENCRYPTION_SECRET` makes saved AI provider keys unreadable. Rotating `SESSION_SECRET` signs everyone out.

## First deploy

```bash
docker build -t larasv2 .
docker run -d --name larasv2 --env-file .env -p 3000:3000 larasv2
```

Without Docker (Node 24):

```bash
bun install --frozen-lockfile   # or npm install
npm run build
npm start                       # runs NODE_ENV=production tsx server.ts
```

On start the server applies the committed migrations (`drizzle/`), then listens. It does not seed data.

Create the first admin once:

```bash
npm run admin:create -- --email you@example.edu --password '<at least 12 characters>'
```

or set `ADMIN_BOOTSTRAP_EMAIL` and `ADMIN_BOOTSTRAP_PASSWORD` for the first start only, then remove them.

## Health and monitoring

- `GET /api/health` returns 200 with `{"status":"ok","db":"ok"}`, 503 when the database is unreachable, and 503 `shutting_down` after SIGTERM. Point your load balancer and uptime monitor at it.
- The Docker image has a built-in `HEALTHCHECK` on the same path.
- Server errors are stored in the `error_events` table (30 day retention). Check them from the admin area, and set up an external alert on the health endpoint, because the app does not page anyone by itself.
- Every `/api` response carries `X-Request-Id`. Ask users for it when they report a problem.

## Deploys and rollback

- Deploys send SIGTERM. The server stops accepting new connections, finishes in-flight requests (up to `SHUTDOWN_TIMEOUT_MS`), closes chat sockets and the database, then exits. Give your platform a stop timeout of at least 30 seconds.
- Migrations only go forward. Before any deploy that includes a new file in `drizzle/`, take a backup (below). To roll back the code, redeploy the previous image; if the new migration is not backwards compatible, restore the backup instead.
- Run one instance. The login rate limiter, the analytics cache and the client error storm cap live in process memory, so a second instance would have weaker limits and stale caches.

## Backups

Production data includes grades and student work. Do both of these:

1. Turn on the database provider's automated backups with point-in-time recovery.
2. Keep your own logical dump, for example nightly:

   ```bash
   pg_dump "$DATABASE_URL" --format=custom --no-owner --file=laras-$(date +%F).dump
   ```

3. Back up the Supabase Storage bucket separately (the database only stores file metadata).
4. **Test a restore before launch**, into an empty database:

   ```bash
   createdb laras_restore_test
   pg_restore --no-owner --dbname=laras_restore_test laras-YYYY-MM-DD.dump
   ```

   then start the app against it and log in. An untested backup is not a backup.

## Browser security headers

Set by `server/middleware/securityHeaders.ts`:
- Always: `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy` (microphone allowed for this origin only), `Cross-Origin-Opener-Policy`.
- Production only: `Strict-Transport-Security` (180 days, no subdomains or preload yet) and a `Content-Security-Policy` with no `unsafe-inline` for scripts. The inline theme script in `index.html` is allowed by hash, computed from `dist/index.html` at start.

If you add a script from another origin, a new font host, an iframe or a client-side call to another API, update the CSP there or the browser will block it. Check the browser console for "Refused to ..." messages after such a change.

## Static files and caching

`dist/assets/*` is fingerprinted and cached for a year. `index.html` is never cached, so new deploys show up on reload. Compression is not done by the app; turn on gzip or brotli in the proxy or CDN.

## CI

`.github/workflows/ci.yml` runs typecheck, translation check, the test suite, the build and a Docker build on every push to `main` and every pull request.

## Not covered here

Load testing of live-class check-in and autosave, an external error tracker, an SMTP transport and email domain setup (SPF and DKIM), a privacy notice, and an accessibility review.
