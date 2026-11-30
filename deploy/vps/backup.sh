#!/usr/bin/env bash
# Nightly logical backup of the Laras v2 database, storage metadata and stored files.
# Keeps 7 days on this host. Copy /opt/laras-v2/backups off-host as well (not configured yet).
set -euo pipefail
cd /opt/laras-v2
ts=$(date -u +%Y%m%dT%H%M%SZ)
umask 077
docker exec laras-v2-db-1 pg_dump -U supabase_admin -d laras --format=custom --no-owner > "backups/laras-$ts.dump.tmp"
mv "backups/laras-$ts.dump.tmp" "backups/laras-$ts.dump"
docker exec laras-v2-db-1 pg_dump -U supabase_admin -d postgres --schema=storage --format=custom --no-owner > "backups/storage-meta-$ts.dump.tmp"
mv "backups/storage-meta-$ts.dump.tmp" "backups/storage-meta-$ts.dump"
tar -czf "backups/storage-files-$ts.tgz" -C volumes storage
find backups -type f -mtime +7 -delete
echo "$(date -u +%FT%TZ) backup ok $ts"
