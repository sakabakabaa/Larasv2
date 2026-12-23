#!/usr/bin/env bash
# Every 5 minutes: restart the app if Docker reports it unhealthy (compose restart policy alone does not).
cd "${LARAS_HOME:-/opt/laras-v2}" || exit 1
# A running deploy holds this lock and handles its own failures.
exec 9>.deploy.lock
flock -n 9 || exit 0
status=$(docker inspect -f '{{.State.Health.Status}}' laras-v2-app-1 2>/dev/null || echo missing)
case "$status" in
  # `up -d` leaves a running container alone, however unhealthy, so it needs a real restart.
  unhealthy) echo "$(date -u +%FT%TZ) app unhealthy, restarting"; docker compose restart app ;;
  missing) echo "$(date -u +%FT%TZ) app missing, starting"; docker compose up -d app ;;
esac
