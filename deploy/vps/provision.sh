#!/usr/bin/env bash
# Runs ON the VPS. Generates all secrets locally (they never leave the host) and writes two
# root-only env files. Safe to re-run: it refuses to overwrite existing env files.
set -euo pipefail
cd /opt/laras-v2
umask 077
if [ -e .env ] || [ -e .env.app ]; then echo "env files already exist, not overwriting"; exit 0; fi

hex() { openssl rand -hex 32; }
b64url() { openssl base64 -A | tr '+/' '-_' | tr -d '='; }
jwt() { # $1=secret $2=role
  local h p s
  h=$(printf '{"alg":"HS256","typ":"JWT"}' | b64url)
  p=$(printf '{"role":"%s","iss":"laras-v2","iat":%s,"exp":%s}' "$2" "$(date +%s)" "$(( $(date +%s) + 315360000 ))" | b64url)
  s=$(printf '%s.%s' "$h" "$p" | openssl dgst -sha256 -hmac "$1" -binary | b64url)
  printf '%s.%s.%s' "$h" "$p" "$s"
}

DB_ADMIN_PASSWORD=$(hex)
LARAS_DB_PASSWORD=$(hex)
STORAGE_JWT_SECRET=$(hex)

cat > .env <<ENV
DB_ADMIN_PASSWORD=${DB_ADMIN_PASSWORD}
STORAGE_JWT_SECRET=${STORAGE_JWT_SECRET}
STORAGE_ANON_KEY=$(jwt "$STORAGE_JWT_SECRET" anon)
STORAGE_SERVICE_ROLE_KEY=$(jwt "$STORAGE_JWT_SECRET" service_role)
ENV

cat > .env.app <<ENV
NODE_ENV=production
PORT=3000
SHUTDOWN_TIMEOUT_MS=25000
APP_BASE_URL=https://v2.laraslernen.com
APP_URL=https://v2.laraslernen.com
TRUSTED_PROXY_COUNT=1
SEED_DB=false
DATABASE_URL=postgres://laras_app:${LARAS_DB_PASSWORD}@db:5432/laras
SUPABASE_URL=http://storage:5000
SUPABASE_SERVICE_ROLE_KEY=$(grep '^STORAGE_SERVICE_ROLE_KEY=' .env | cut -d= -f2-)
SUPABASE_STORAGE_BUCKET=larasv2-files
SESSION_SECRET=$(hex)
SUPPORT_HASH_KEY=$(hex)
AI_KEY_ENCRYPTION_SECRET=$(hex)
RESEARCH_EXPORT_KEY=$(hex)
STORAGE_SIGNING_SECRET=$(hex)
ENV
echo "$LARAS_DB_PASSWORD" > .laras_db_password
chmod 600 .env .env.app .laras_db_password
mkdir -p volumes/db volumes/storage backups
echo "provisioned (secrets written, not printed)"
