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

ln -sfn "$ROOT/.env" "$RELEASE/.env"
cd "$RELEASE"
npm ci
npm run build

ln -sfn "$RELEASE" "$ROOT/current.next"
mv -Tf "$ROOT/current.next" "$CURRENT"

rollback() {
  status=$?
  if [ "$status" -ne 0 ]; then
    echo "Deployment failed; restoring previous release" >&2
    if [ -n "$PREVIOUS" ] && [ -d "$PREVIOUS" ]; then
      ln -sfn "$PREVIOUS" "$ROOT/current.rollback"
      mv -Tf "$ROOT/current.rollback" "$CURRENT"
      pm2 startOrReload "$ROOT/current/ecosystem.config.js" --update-env || true
    else
      pm2 delete web-dashboard || true
      rm -f "$CURRENT"
    fi
  fi
  exit "$status"
}
trap rollback EXIT

pm2 startOrReload "$CURRENT/ecosystem.config.js" --update-env
for attempt in $(seq 1 30); do
  if curl --fail --silent http://127.0.0.1:3000/api/health >/dev/null; then
    pm2 save
    trap - EXIT
    echo "Deployed $SHA successfully"
    exit 0
  fi
  sleep 2
done

echo "Health check failed at http://127.0.0.1:3000/api/health" >&2
exit 1
