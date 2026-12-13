#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

# Isolate the database, images and network from any existing Compose project.
project="basecamp-smoke-$(openssl rand -hex 8)"
compose=(docker compose --env-file /dev/null -p "$project" -f docker-compose.prod.yaml)
export POSTGRES_PASSWORD="$(openssl rand -hex 32)"
export BETTER_AUTH_SECRET="$(openssl rand -base64 32)"
export BASECAMP_ENCRYPTION_KEY="$(openssl rand -base64 32)"
export ATTENDANCE_TOTP_SECRET=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP
export BETTER_AUTH_URL=https://dashboard.example.test
export BASECAMP_BOOTSTRAP_ADMIN_DISCORD_IDS='' ATTENDANCE_TRUSTED_PROXY='' DASHBOARD_PORT=0
trap '"${compose[@]}" down --volumes --rmi local' EXIT

"${compose[@]}" up -d --wait --wait-timeout 90 postgres
roles=$("${compose[@]}" exec -T postgres psql -X -w -U postgres -d basecamp -Atc "
  SELECT rolname FROM pg_authid
  WHERE (rolname = 'postgres' AND rolpassword IS NULL)
     OR (rolname = 'basecamp' AND rolcanlogin AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole
         AND rolpassword IS NOT NULL
         AND oid = (SELECT datdba FROM pg_database WHERE datname = current_database()))
  ORDER BY rolname")
[[ "$roles" == $'basecamp\npostgres' ]] || { echo 'Unexpected PostgreSQL roles' >&2; exit 1; }

if [[ ${1:-} == --postgres-only ]]; then
  # The existing test volume keeps its original password. A readiness-only
  # probe would incorrectly report success with the new credentials.
  export POSTGRES_PASSWORD="$(openssl rand -hex 32)"
  "${compose[@]}" up -d postgres
  cid=$("${compose[@]}" ps -q postgres)
  for attempt in {1..20}; do
    result=$(docker inspect --format '{{range .State.Health.Log}}{{.ExitCode}} {{.Output}}{{end}}' "$cid")
    if [[ "$result" == *'2 psql:'*'password authentication failed for user "basecamp"'* ]]; then
      echo "Verified PostgreSQL initialization, role privileges and authenticated health check."
      exit 0
    fi
    sleep 1
  done
  echo 'Expected the health check to reject the wrong database password' >&2
  exit 1
fi

"${compose[@]}" build api dashboard
for service in api dashboard; do
  docker image inspect "$project-$service" --format "$service Docker image size: {{.Size}} bytes"
done
operator() {
  "${compose[@]}" run --rm --no-deps -T api node "$@"
}
operator --input-type=module -e '
  import { Client } from "pg";
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  const { rows: [role] } = await client.query("SELECT rolsuper, rolcreatedb, rolcreaterole FROM pg_roles WHERE rolname = current_user");
  await client.end();
  if (role.rolsuper || role.rolcreatedb || role.rolcreaterole) process.exit(1);
'
operator scripts/migrate.ts
operator scripts/migrate.ts
operator scripts/set-discord-server.ts 100000000000000001
printf '%s\n' 'fixture-secret' | operator scripts/recover-discord-oauth.ts set 100000000000000010
operator scripts/recover-discord-oauth.ts discard-pending
"${compose[@]}" up -d --wait --wait-timeout 90
origin="http://$("${compose[@]}" port dashboard 3000)"
curl -fsS "$origin/auth" | grep -i 'discord' >/dev/null
test "$(curl -fsS "$origin/api/auth/get-session")" = null
# Check that the encrypted client was loaded without contacting Discord.
curl -fsS "$origin/api/auth/sign-in/social" -H 'Content-Type: application/json' \
  -H "Origin: $BETTER_AUTH_URL" -d '{"provider":"discord","disableRedirect":true}' |
  grep 'client_id=100000000000000010' >/dev/null
"${compose[@]}" exec -T dashboard node -e '
  if (process.getuid() === 0 || process.env.DATABASE_URL || process.env.BASECAMP_ENCRYPTION_KEY) process.exit(1);
'
"${compose[@]}" exec -T api node -e 'if (process.getuid() === 0) process.exit(1)'
echo "Verified container setup, health, dashboard and anonymous session proxy."
