#!/usr/bin/env bash
# Copy the newest Laras v2 backups and the stored files off this host with rclone.
# Needs an rclone remote named "laras-offsite" (use an rclone *crypt* remote so student data is
# encrypted before it leaves the server). Does nothing, and says so, until that remote exists.
# One-time setup, details in docs/CUTOVER.md:  rclone config   (create base remote, then a crypt remote "laras-offsite")
set -euo pipefail
cd /opt/laras-v2
REMOTE="${OFFSITE_REMOTE:-laras-offsite}"
if ! rclone listremotes 2>/dev/null | grep -qx "${REMOTE}:"; then
  echo "$(date -u +%FT%TZ) offsite skipped: rclone remote '${REMOTE}:' not configured"
  exit 0
fi
db=$(ls -1t backups/laras-*.dump | head -1)
meta=$(ls -1t backups/storage-meta-*.dump | head -1)
rclone copy "$db" "${REMOTE}:db/" --quiet
rclone copy "$meta" "${REMOTE}:db/" --quiet
# Files are synced incrementally (no daily 900 MB tarball). Deleted files move to a dated archive for 30 days.
rclone sync volumes/storage "${REMOTE}:storage/current" --backup-dir "${REMOTE}:storage/deleted/$(date -u +%Y%m%d)" --quiet
rclone delete "${REMOTE}:db" --min-age 30d --quiet || true
rclone delete "${REMOTE}:storage/deleted" --min-age 30d --quiet || true
# Prove the copy is readable: the newest dump must exist remotely with the same size.
local_size=$(stat -c %s "$db")
remote_size=$(rclone size "${REMOTE}:db/$(basename "$db")" --json | python3 -c 'import sys,json;print(json.load(sys.stdin)["bytes"])')
[ "$local_size" = "$remote_size" ] || { echo "offsite verify FAILED for $db" >&2; exit 1; }
touch /etc/laras-v2-offsite.ok
echo "$(date -u +%FT%TZ) offsite ok $(basename "$db")"
