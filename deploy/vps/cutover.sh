#!/usr/bin/env bash
# Cut Laras v2 over to the apex domain (https://laraslernen.com).
# Run ON THE VPS as root, AFTER the cutover/apex-domain branch is merged into main:
#   /opt/laras-v2/repo/deploy/vps/cutover.sh          # preflight checks only (changes nothing)
#   /opt/laras-v2/repo/deploy/vps/cutover.sh --go     # back up, switch env, deploy, verify
# Roll back with rollback-cutover.sh (same folder). v1 keeps running untouched; v2 takes the apex
# because its Traefik router outranks v1's priority-1 router. v2.laraslernen.com keeps working.
set -euo pipefail
cd /opt/laras-v2
GO="${1:-}"
APEX=laraslernen.com
fail=0
ok()   { echo "  ok   $*"; }
bad()  { echo "  FAIL $*"; fail=1; }

echo "== preflight =="
ip=$(curl -fsS https://api.ipify.org 2>/dev/null || true)
dns=$(getent hosts "$APEX" | awk '{print $1}' | head -1)
[ -n "$dns" ] && [ "$dns" = "$ip" ] && ok "DNS $APEX -> $dns (this server)" || bad "DNS $APEX -> '${dns:-none}' but this server is '${ip:-?}'"
grep -q '^APP_URL=' .env.app && ok ".env.app has APP_URL" || bad ".env.app has no APP_URL"
if grep -qE '^(SMTP_HOST|RESEND_API_KEY|MAILER_WEBHOOK_URL)=.+' .env.app; then ok "mailer configured"; else bad "no mailer configured in .env.app (password reset / recovery email will not send)"; fi
latest=$(ls -1t backups/laras-*.dump 2>/dev/null | head -1 || true)
if [ -n "$latest" ] && [ "$(find "$latest" -mmin -1500 | wc -l)" = 1 ]; then ok "recent DB backup: $latest"; else bad "no DB backup in the last 25h"; fi
if [ -f /etc/laras-v2-offsite.ok ]; then ok "off-site backup verified"; else echo "  warn off-site backup not verified (see docs/CUTOVER.md)"; fi
curl -fsS -o /dev/null https://v2.laraslernen.com/api/health && ok "v2 healthy" || bad "v2 not healthy"
[ "$fail" = 0 ] || { echo "preflight failed; nothing changed."; exit 1; }
[ "$GO" = "--go" ] || { echo "preflight ok. Re-run with --go to switch."; exit 0; }

echo "== switching =="
./backup.sh
cp -p .env.app ".env.app.pre-cutover"
cp .deployed-sha .pre-cutover-sha
sed -i -E "s#^(APP_URL|APP_BASE_URL)=.*#\1=https://$APEX#" .env.app
./deploy.sh
for i in $(seq 1 40); do
  if curl -fsS -o /dev/null "https://$APEX/api/health" && curl -fsS "https://$APEX/api/health" | grep -qiE 'ok|healthy|true'; then
    echo "cutover complete: https://$APEX is served by Laras v2"; exit 0
  fi
  sleep 3
done
echo "apex did not become healthy. Run: $(dirname "$0")/rollback-cutover.sh" >&2
exit 1
