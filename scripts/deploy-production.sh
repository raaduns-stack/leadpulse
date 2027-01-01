#!/usr/bin/env bash
set -Eeuo pipefail

ROOT="/opt/leadpulse"
SHA="${1:?release SHA required}"
RELEASE="$ROOT/releases/$SHA"
CURRENT="$ROOT/current"
PREVIOUS=""

case "$SHA" in
  (*[!0-9a-f]*|'') echo "Invalid release SHA" >&2; exit 2 ;;
esac

test -d "$RELEASE"
test -f "$ROOT/.env" || { echo "Missing $ROOT/.env; refusing deployment" >&2; exit 1; }
test -f "$RELEASE/package-lock.json"
test -f "$RELEASE/ecosystem.config.js"
command -v node >/dev/null
command -v npm >/dev/null
command -v pm2 >/dev/null
command -v curl >/dev/null

if [ -L "$CURRENT" ]; then PREVIOUS="$(readlink -f "$CURRENT")"; fi

rollback() {
  status=$?
  if [ "$status" -ne 0 ]; then
    echo "Deployment failed; restoring previous release" >&2
    if [ -n "$PREVIOUS" ] && [ -d "$PREVIOUS" ]; then
      ln -sfn "$PREVIOUS" "$ROOT/current.rollback"
      mv -Tf "$ROOT/current.rollback" "$CURRENT"
      pm2 startOrReload "$ROOT/current/ecosystem.config.js" --update-env || true
      pm2 restart crawleforge-daemon --update-env >/dev/null 2>&1 || true
    fi
  fi
  exit "$status"
}
trap rollback EXIT

ln -sfn "$ROOT/.env" "$RELEASE/.env"
cd "$RELEASE"
if [ "$PREVIOUS" = "$RELEASE" ]; then
  echo "Refusing to replace dependencies in the active production release" >&2
  exit 1
fi
# A failed prior install can leave a partial tree; remove only this inactive release's
# dependencies before npm ci so npm never has to reconcile a corrupt node_modules tree.
rm -rf -- "$RELEASE/node_modules"
npm ci
npm run build

# Production migrations remain disabled unless explicitly authorized for this deployment.
if [ "${LEADPULSE_APPLY_MIGRATIONS:-false}" = "true" ]; then
  command -v pg_dump >/dev/null
  command -v pg_restore >/dev/null
  ENV_FILE="$ROOT/.env"
  DATABASE_URL="$(node -e 'const fs=require("fs");const line=fs.readFileSync(process.argv[1],"utf8").split(/\r?\n/).find(x=>x.startsWith("DATABASE_URL="));if(!line)process.exit(2);let v=line.slice("DATABASE_URL=".length).trim();if((v.startsWith('"')&&v.endsWith('"'))||(v.charCodeAt(0)===39&&v.charCodeAt(v.length-1)===39))v=v.slice(1,-1);process.stdout.write(v)' "$ENV_FILE")"
  export DATABASE_URL
  if [ -z "$DATABASE_URL" ]; then echo "DATABASE_URL missing from production environment" >&2; exit 1; fi
  BACKUP_DIR="$ROOT/backups"
  mkdir -p "$BACKUP_DIR"
  chmod 700 "$BACKUP_DIR"
  BACKUP_FILE="$BACKUP_DIR/leadpulse-$SHA-$(date -u +%Y%m%dT%H%M%SZ).dump"
  pg_dump --format=custom --no-owner --no-acl --schema=public "$DATABASE_URL" --file "$BACKUP_FILE"
  test -s "$BACKUP_FILE" || { echo "Production DB backup is empty" >&2; exit 1; }
  pg_restore --list "$BACKUP_FILE" >/dev/null
  npm run db:migrate -- --apply
  npm run db:migrate -- --check
  chmod 600 "$BACKUP_FILE"
  unset DATABASE_URL
else
  echo "Production DB backup and migration application skipped; LEADPULSE_APPLY_MIGRATIONS is not true"
fi

# Generate SearXNG settings from encrypted production admin settings, then start
# only the private Gate 4 sidecars before enabling the worker process.
LEADPULSE_ENRICHMENT_COMPOSE_FILE="$RELEASE/services/docker-compose.enrichment.yml" \
  node --env-file="$ROOT/.env" --experimental-strip-types scripts/sync-enrichment.ts
LEADPULSE_ENRICHMENT_COMPOSE_FILE="$RELEASE/services/docker-compose.enrichment.yml" \
  docker compose -f "$RELEASE/services/docker-compose.enrichment.yml" up -d --build
for attempt in $(seq 1 90); do
  if curl --fail --silent 'http://127.0.0.1:8080/healthz' >/dev/null \
    && curl --fail --silent http://127.0.0.1:8090/health >/dev/null \
    && docker inspect --format '{{.State.Running}}' leadpulse-reacher 2>/dev/null | grep -qx true; then
    break
  fi
  if [ "$attempt" -eq 90 ]; then echo "Gate 4 sidecar health check failed" >&2; exit 1; fi
  sleep 2
done

ln -sfn "$RELEASE" "$ROOT/current.next"
mv -Tf "$ROOT/current.next" "$CURRENT"

# Stop the legacy daemon first; keep its PM2 entry until the new release passes health checks
# so rollback can restart it if activation fails.
pm2 stop crawleforge-daemon >/dev/null 2>&1 || true
pm2 startOrReload "$CURRENT/ecosystem.config.js" --update-env
for attempt in $(seq 1 30); do
  if curl --fail --silent http://127.0.0.1:3000/api/health >/dev/null; then
    pm2 save
    trap - EXIT
    pm2 delete crawleforge-daemon >/dev/null 2>&1 || true
    pm2 save >/dev/null 2>&1 || true
    echo "Deployed $SHA successfully"
    exit 0
  fi
  sleep 2
done

echo "Health check failed at http://127.0.0.1:3000/api/health" >&2
exit 1
