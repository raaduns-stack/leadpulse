#!/usr/bin/env bash
set -Eeuo pipefail

ROOT="/opt/leadpulse"
SHA="${1:?release SHA required}"
RELEASE="$ROOT/releases/$SHA"
CURRENT="$ROOT/current"
PREVIOUS=""
BACKUP_TMP=""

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
  if [ -n "$BACKUP_TMP" ]; then rm -f -- "$BACKUP_TMP"; fi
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

# Retain the active release, previous known-good release, and four recent alternatives.
# Run only after the new release has passed its production health check.
prune_production_releases() {
  local current_release release link resolved process_path referenced in_use removed kept i
  local -a recent=() candidates=() symlink_sources=() symlink_targets=() process_paths=()
  local -A keep=()
  local removed_total=0 skipped_total=0

  current_release="$(readlink -f "$CURRENT")"
  if [[ -z "$current_release" || "$current_release" != "$ROOT/releases/"* || ! -d "$current_release" ]]; then
    echo "Release retention skipped: current release target is invalid" >&2
    return 1
  fi
  keep["$current_release"]=1
  kept=0
  if [[ -n "$PREVIOUS" && "$PREVIOUS" != "$current_release" && "$PREVIOUS" == "$ROOT/releases/"* && -d "$PREVIOUS" ]]; then
    keep["$PREVIOUS"]=1
    kept=1
  fi

  mapfile -t recent < <(
    find "$ROOT/releases" -mindepth 1 -maxdepth 1 -type d -printf '%T@ %p\n' |
      sort -nr | cut -d' ' -f2-
  )
  for release in "${recent[@]}"; do
    [[ "$release" == "$current_release" || -n "${keep[$release]+x}" ]] && continue
    keep["$release"]=1
    kept=$((kept + 1))
    [[ "$kept" -ge 5 ]] && break
  done

  for release in "${recent[@]}"; do
    [[ -n "${keep[$release]+x}" ]] || candidates+=("$release")
  done

  # Snapshot external symlinks and running process paths before deleting anything.
  while IFS= read -r -d '' link; do
    resolved="$(readlink -f -- "$link" 2>/dev/null || true)"
    [[ -n "$resolved" ]] || continue
    symlink_sources+=("$link")
    symlink_targets+=("$resolved")
  done < <(find /opt /var/www -type l -print0 2>/dev/null)

  for process_path in /proc/[0-9]*/cwd /proc/[0-9]*/exe; do
    resolved="$(readlink "$process_path" 2>/dev/null || true)"
    [[ -n "$resolved" ]] && process_paths+=("$resolved")
  done

  # A candidate referenced by another symlink or active process is preserved.
  # Repeat passes allow dependent obsolete releases to be removed safely first.
  while :; do
    removed=0
    for release in "${candidates[@]}"; do
      [[ -d "$release" && ! -L "$release" ]] || continue
      resolved="$(realpath -e -- "$release" 2>/dev/null || true)"
      [[ "$resolved" == "$release" && "$(dirname "$resolved")" == "$ROOT/releases" ]] || continue

      referenced=0
      for i in "${!symlink_sources[@]}"; do
        link="${symlink_sources[$i]}"
        [[ -L "$link" ]] || continue
        resolved="${symlink_targets[$i]}"
        case "$resolved" in
          "$release"|"$release"/*)
            case "$link" in
              "$release"|"$release"/*) ;;
              *) referenced=1; break ;;
            esac
            ;;
        esac
      done
      [[ "$referenced" -eq 0 ]] || continue

      in_use=0
      for process_path in "${process_paths[@]}"; do
        case "$process_path" in
          "$release"|"$release"/*) in_use=1; break ;;
        esac
      done
      [[ "$in_use" -eq 0 ]] || continue

      rm -rf --one-file-system -- "$release"
      removed=$((removed + 1))
      removed_total=$((removed_total + 1))
    done
    [[ "$removed" -gt 0 ]] || break
  done

  for release in "${candidates[@]}"; do
    [[ -d "$release" ]] && skipped_total=$((skipped_total + 1))
  done
  echo "Release retention: removed $removed_total obsolete release directories; preserved $skipped_total candidates because they may still be referenced or in use"
}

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
  # The application role cannot read Listmonk-owned tables; use the local PostgreSQL
  # superuser to back up the complete persistent database without changing grants.
  # Stage the archive in /tmp because the protected backup directory is root-only.
  BACKUP_TMP="$(sudo -u postgres mktemp --suffix=.dump "/tmp/leadpulse-backup-$SHA-XXXXXX")"
  sudo -u postgres pg_dump --format=custom --no-owner --no-acl --dbname=leadpulse_uk --file="$BACKUP_TMP"
  test -s "$BACKUP_TMP" || { echo "Production DB backup is empty" >&2; exit 1; }
  BACKUP_TOC="$(sudo -u postgres pg_restore --list "$BACKUP_TMP")"
  printf '%s\\n' "$BACKUP_TOC" | grep -q 'TABLE DATA public ' || { echo "Production DB backup is missing public table data" >&2; exit 1; }
  printf '%s\\n' "$BACKUP_TOC" | grep -q 'TABLE DATA listmonk ' || { echo "Production DB backup is missing Listmonk table data" >&2; exit 1; }
  install -o root -g root -m 600 "$BACKUP_TMP" "$BACKUP_FILE"
  rm -f -- "$BACKUP_TMP"
  BACKUP_TMP=""
  npm run db:migrate -- --apply
  npm run db:migrate -- --check
  unset DATABASE_URL
else
  echo "Production DB backup and migration application skipped; LEADPULSE_APPLY_MIGRATIONS is not true"
fi

# Generate SearXNG settings from encrypted production admin settings, then start
# only the private Gate 4 sidecars before enabling the worker process.
LEADPULSE_ENRICHMENT_COMPOSE_FILE="$RELEASE/services/docker-compose.enrichment.yml" \
  node --env-file="$ROOT/.env" --experimental-strip-types scripts/sync-enrichment.ts
LEADPULSE_ENRICHMENT_COMPOSE_FILE="$RELEASE/services/docker-compose.enrichment.yml" \
  docker compose --project-name services --project-directory "$ROOT" \
    -f "$RELEASE/services/docker-compose.enrichment.yml" up -d --build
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
    prune_production_releases || echo "WARNING: release retention did not complete; no active release was changed" >&2
    echo "Deployed $SHA successfully"
    exit 0
  fi
  sleep 2
done

echo "Health check failed at http://127.0.0.1:3000/api/health" >&2
exit 1
