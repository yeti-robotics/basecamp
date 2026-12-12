#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

# Only this run's container receives writes. Never use the Compose service or a caller's URL.
password=$(node -p "require('node:crypto').randomBytes(32).toString('hex')")
database="basecamp_e2e_${password:0:16}"
cid=$(docker run -d --rm --label basecamp.browser-tests --tmpfs /var/lib/postgresql/data \
  --publish 127.0.0.1::5432 --env POSTGRES_USER=e2e --env "POSTGRES_DB=$database" \
  --env "POSTGRES_PASSWORD=$password" postgres:17)
trap 'docker rm -f "$cid" >/dev/null' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
address=$(docker port "$cid" 5432/tcp)
[[ "$address" =~ ^127\.0\.0\.1:[0-9]+$ ]]
export DATABASE_URL="postgresql://e2e:$password@$address/$database"
for attempt in {1..60}; do
  if docker exec "$cid" pg_isready -qh 127.0.0.1 -U e2e -d "$database"; then break; fi
  if [[ $attempt == 60 ]]; then docker logs "$cid"; exit 1; fi
  sleep 1
done

export TZ=UTC BASECAMP_TIME_ZONE=America/New_York
export API_INTERNAL_URL=http://127.0.0.1:43171 BETTER_AUTH_URL=http://127.0.0.1:43170
export BETTER_AUTH_SECRET="$password" ATTENDANCE_DISPLAY_SESSION_SECRET="$password"
export ATTENDANCE_TOTP_SECRET=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP
export BOT_SETTINGS_ENCRYPTION_KEY="$(node -p "require('node:crypto').randomBytes(32).toString('base64')")"
export DISCORD_DEVELOPMENT_GUILD_ID=''
export BASECAMP_BOOTSTRAP_ADMIN_DISCORD_IDS='' ATTENDANCE_TRUSTED_PROXY=''
export BASECAMP_LOCAL_IMPERSONATION=true NEXT_TELEMETRY_DISABLED=1

pnpm --filter api db:migrate
node apps/api/scripts/set-discord-server.ts 100000000000000001
printf '%s\n' 'test-client-secret' | node apps/api/scripts/recover-discord-oauth.ts set 100000000000000010
docker exec -i "$cid" psql -X -v ON_ERROR_STOP=1 -U e2e -d "$database" < e2e/fixtures.sql
pnpm --filter @repo/attendance-code --filter @repo/contracts build
pnpm --filter api build
pnpm --dir e2e exec tsc
pnpm --dir e2e exec playwright test "$@"
