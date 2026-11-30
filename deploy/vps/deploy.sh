#!/usr/bin/env bash
# Deploy Laras v2 from GitHub only. The server never receives code any other way.
# Usage: ./deploy.sh [ref]     (default: origin/main; pass a commit sha to pin or roll back)
set -euo pipefail
cd /opt/laras-v2
REF="${1:-origin/main}"
export GIT_SSH_COMMAND="ssh -i /root/.ssh/laras_v2_deploy -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes"

[ -d repo/.git ] || git clone --quiet git@github.com:sakabakabaa/Larasv2.git repo
git -C repo fetch --quiet --prune origin
git -C repo checkout --quiet --detach "$REF"
NEW="$(git -C repo rev-parse HEAD)"

# Keep the server-side runner and its compose/gateway config in step with the repo.
if ! cmp -s repo/deploy/vps/deploy.sh "$0"; then
  cp repo/deploy/vps/deploy.sh deploy.sh.next && chmod +x deploy.sh.next && mv deploy.sh.next deploy.sh
  exec ./deploy.sh "$@"
fi
install -m 644 repo/deploy/vps/docker-compose.yml docker-compose.yml
install -m 644 repo/deploy/vps/gateway.conf gateway.conf
OLD="$(cat .deployed-sha 2>/dev/null || true)"
echo "deploying ${NEW:0:9} (was ${OLD:0:9})"

# Back up first whenever a database migration is part of the change (or on the first run).
if [ -z "$OLD" ] || ! git -C repo cat-file -e "$OLD^{commit}" 2>/dev/null \
   || [ -n "$(git -C repo diff --name-only "$OLD" "$NEW" -- drizzle/)" ]; then
  ./backup.sh
fi

# Build context is an exact export of the commit: no .git, no local edits.
rm -rf src && mkdir src
git -C repo archive "$NEW" | tar -x -C src
nice -n 15 docker compose build app
docker compose up -d app

for i in $(seq 1 60); do
  if curl -fsS -o /dev/null https://v2.laraslernen.com/api/health; then
    echo "$NEW" > .deployed-sha
    echo "$(date -u +%FT%TZ) deployed $NEW" >> deploy.log
    echo "healthy: ${NEW:0:9}"
    exit 0
  fi
  sleep 3
done
echo "NOT healthy after deploy of ${NEW:0:9}. Roll back: ./deploy.sh ${OLD:-<previous sha>}" >&2
exit 1
