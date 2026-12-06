#!/usr/bin/env bash
# Undo cutover.sh: v1 serves https://laraslernen.com again, v2 stays on https://v2.laraslernen.com.
# Run ON THE VPS as root. Takes ~1-2 minutes (redeploys the pre-cutover commit).
set -euo pipefail
cd /opt/laras-v2
[ -f .pre-cutover-sha ] || { echo "no .pre-cutover-sha: was cutover.sh run?" >&2; exit 1; }
cp -p .env.app.pre-cutover .env.app
./deploy.sh "$(cat .pre-cutover-sha)"
curl -fsS -o /dev/null https://laraslernen.com/ && echo "apex is back on v1 (checks: curl -sI https://laraslernen.com | head -3)"
