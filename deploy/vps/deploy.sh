#!/usr/bin/env bash
# Deploy Laras v2 from GitHub only. The server never receives code any other way.
# Usage: ./deploy.sh [ref]     (default: origin/main; pass a commit sha to pin or roll back)
# If the new version does not become healthy, the version that was running is put back.
set -euo pipefail
cd "${LARAS_HOME:-/opt/laras-v2}"
REF="${1:-origin/main}"
HEALTH_TRIES="${HEALTH_TRIES:-60}"
HEALTH_WAIT="${HEALTH_WAIT:-3}"
IMAGE=laras-v2-app
export GIT_SSH_COMMAND="ssh -i /root/.ssh/laras_v2_deploy -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes"

exec 9>.deploy.lock
flock -n 9 || { echo "another deploy is running" >&2; exit 1; }

[ -d repo/.git ] || git clone --quiet git@github.com:sakabakabaa/Larasv2.git repo
git -C repo fetch --quiet --prune origin
git -C repo checkout --quiet --detach "$REF"
NEW="$(git -C repo rev-parse HEAD)"

# Keep the server-side runner in step with the repo.
if ! cmp -s repo/deploy/vps/deploy.sh "$0"; then
  cp repo/deploy/vps/deploy.sh deploy.sh.next && chmod +x deploy.sh.next && mv deploy.sh.next deploy.sh
  exec ./deploy.sh "$@"
fi
OLD="$(cat .deployed-sha 2>/dev/null || true)"
echo "deploying ${NEW:0:9} (was ${OLD:0:9})"

# Before a database migration, dump the database on this host. Files are not touched by migrations.
if [ -z "$OLD" ] || ! git -C repo cat-file -e "$OLD^{commit}" 2>/dev/null \
   || [ -n "$(git -C repo diff --name-only "$OLD" "$NEW" -- drizzle/)" ]; then
  dump="pre-migration/laras-$(date -u +%Y%m%dT%H%M%SZ).dump"
  mkdir -p pre-migration
  chmod 700 pre-migration
  (umask 077; docker exec laras-v2-db-1 pg_dump -U supabase_admin -d laras --format=custom --no-owner > "$dump.tmp")
  mv "$dump.tmp" "$dump"
  ls -1t pre-migration/*.dump | tail -n +4 | xargs -r rm -f
  echo "database copy: $dump"
fi

# Build context is an exact export of the commit: no .git, no local edits.
rm -rf src && mkdir src
git -C repo archive "$NEW" | tar -x -C src

# Build beside the running version. A failed build stops here with the site untouched.
APP_TAG=candidate nice -n 15 docker compose -f repo/deploy/vps/docker-compose.yml --project-directory . build app

RUNNING="$(docker inspect -f '{{.Image}}' laras-v2-app-1 2>/dev/null || true)"
[ -z "$RUNNING" ] || docker tag "$RUNNING" "$IMAGE:previous"
for f in docker-compose.yml gateway.conf; do
  [ ! -f "$f" ] || cp -p "$f" "$f.previous"
  install -m 644 "repo/deploy/vps/$f" "$f"
done
install -m 755 repo/deploy/vps/watchdog.sh watchdog.sh
docker tag "$IMAGE:candidate" "$IMAGE:latest"

app_healthy() {
  docker compose exec -T app node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" >/dev/null 2>&1
}
wait_healthy() {
  local i
  for i in $(seq 1 "$HEALTH_TRIES"); do
    if app_healthy; then return 0; fi
    sleep "$HEALTH_WAIT"
  done
  return 1
}

if docker compose up -d app && wait_healthy; then
  echo "$NEW" > .deployed-sha
  echo "$(date -u +%FT%TZ) deployed $NEW" >> deploy.log
  # The app is fine at this point, so a failure here is routing or DNS and going back would not help.
  if curl -fsS --retry 10 --retry-all-errors --retry-delay 3 -o /dev/null https://v2.laraslernen.com/api/health; then
    echo "healthy: ${NEW:0:9}"
    exit 0
  fi
  echo "The app is healthy but the public address does not answer. Check Traefik and Cloudflare." >&2
  exit 1
fi

echo "NOT healthy: ${NEW:0:9}. Last log lines:" >&2
docker compose logs --tail 40 app >&2 || true
if [ -z "$RUNNING" ]; then
  echo "There is no earlier version to go back to." >&2
  exit 1
fi
for f in docker-compose.yml gateway.conf; do
  [ ! -f "$f.previous" ] || cp -p "$f.previous" "$f"
done
docker tag "$IMAGE:previous" "$IMAGE:latest"
docker compose up -d app
echo "$(date -u +%FT%TZ) FAILED $NEW, went back to ${OLD:-the previous image}" >> deploy.log
if wait_healthy; then
  echo "Went back to ${OLD:0:9}, which is healthy. Database changes from ${NEW:0:9}, if any, stay in place." >&2
else
  echo "Went back to ${OLD:0:9}, but it is NOT healthy either. Check the database." >&2
fi
exit 1
