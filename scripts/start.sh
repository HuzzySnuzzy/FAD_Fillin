#!/bin/bash
# Pterodactyl startup command for the FAD site: `bash scripts/start.sh`
#
# Updates the site before starting it (when AUTO_UPDATE is on), and restarts it when
# it finds a new version while running (exit code 75). Any other exit stops the server.

main() {
  cd "$(dirname "$0")/.." || exit 1
  local stopping=0 code
  trap 'stopping=1' INT TERM
  export FAD_SUPERVISED=true

  while true; do
    case "${AUTO_UPDATE:-true}" in
      true | 1 | yes | on) bash scripts/update.sh || echo "[start] Starting the current version." ;;
    esac
    if [ ! -d node_modules ]; then
      npm ci --omit=dev --no-audit --no-fund || exit 1
    fi

    node src/server.js &
    local pid=$!
    # Pass stop signals from Pterodactyl on to the site.
    trap 'stopping=1; kill -TERM "$pid" 2>/dev/null' INT TERM
    wait "$pid"
    code=$?
    # `wait` returns early when a signal arrives; wait for the site to finish shutting down.
    while kill -0 "$pid" 2>/dev/null; do
      wait "$pid"
      code=$?
    done
    trap 'stopping=1' INT TERM

    if [ "$stopping" = 1 ]; then
      exit 0
    fi
    if [ "$code" = 75 ]; then
      echo "[start] Restarting to apply an update…"
      continue
    fi
    exit "$code"
  done
}

# Everything runs inside main() so bash has read the whole file before an
# update can replace it.
main "$@"
exit $?
