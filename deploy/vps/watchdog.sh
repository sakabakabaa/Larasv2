#!/usr/bin/env bash
# Every 5 minutes: restart the app if Docker reports it unhealthy (compose restart policy alone does not).
status=$(docker inspect -f '{{.State.Health.Status}}' laras-v2-app-1 2>/dev/null || echo missing)
if [ "$status" = "unhealthy" ] || [ "$status" = "missing" ]; then
  echo "$(date -u +%FT%TZ) app $status, restarting"
  cd /opt/laras-v2 && docker compose up -d app
fi
