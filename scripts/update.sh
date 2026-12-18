#!/bin/bash
# Updates the FAD site in place from its git remote, then reinstalls its packages.
# If anything fails, it rolls back to the version that was running before.
# Only touches the checkout it lives in. data/ (submissions, uploads, your
# site.json and logo) and .env are not in git, so they are always kept.
#
# Usage: bash scripts/update.sh
# Env:   GIT_BRANCH (default main), GIT_REPO (optional: switch the remote URL)
#
# A version that fails to install is written to .fad-update-failed and skipped
# until a newer one is pushed.

main() {
  set -uo pipefail
  cd "$(dirname "$0")/.." || exit 1
  local root branch old new
  root="$(pwd)"
  FAILED_MARKER="$root/.fad-update-failed"
  branch="${GIT_BRANCH:-main}"
  export GIT_TERMINAL_PROMPT=0

  if [[ ! "$branch" =~ ^[A-Za-z0-9._/-]+$ ]]; then
    echo "[update] Invalid GIT_BRANCH '$branch', skipping update."
    return 0
  fi
  if [ ! -d .git ] || ! command -v git > /dev/null; then
    echo "[update] Not a git checkout (or git missing), skipping update."
    return 0
  fi

  g() { git -c safe.directory="$root" "$@"; }

  if [ -n "${GIT_REPO:-}" ] && [ "$(g remote get-url origin 2>/dev/null)" != "$GIT_REPO" ]; then
    g remote set-url origin "$GIT_REPO"
  fi

  echo "[update] Checking for updates on ${branch}…"
  if ! timeout 120 git -c safe.directory="$root" fetch --quiet --depth 1 origin "$branch"; then
    echo "[update] Could not reach the git remote, starting the current version."
    return 0
  fi

  old="$(g rev-parse HEAD)"
  new="$(g rev-parse FETCH_HEAD)"
  if [ "$old" = "$new" ]; then
    echo "[update] Already up to date (${old:0:7})."
    return 0
  fi
  if [ -f "$FAILED_MARKER" ] && [ "$(cat "$FAILED_MARKER")" = "$new" ]; then
    echo "[update] ${new:0:7} failed to install before, staying on ${old:0:7} until a newer version is pushed."
    return 0
  fi
  if [ -n "$(g status --porcelain --untracked-files=no)" ]; then
    echo "[update] Files in the site's folder were edited by hand, not overwriting them. Skipping update."
    echo "[update] (Put your own text in data/site.json and your logo in data/branding/ instead: those are kept.)"
    return 0
  fi

  echo "[update] Updating ${old:0:7} -> ${new:0:7}"
  g reset --quiet --hard "$new"
  if install; then
    rm -f "$FAILED_MARKER"
    echo "[update] Updated to ${new:0:7}."
    return 0
  fi

  echo "[update] Update failed. Rolling back to ${old:0:7}…"
  echo "$new" > "$FAILED_MARKER"
  g reset --quiet --hard "$old"
  if install; then
    echo "[update] Rolled back to ${old:0:7}."
  else
    echo "[update] Rollback install failed too. Reinstall the server from Pterodactyl to repair it."
  fi
  return 1
}

install() {
  npm ci --omit=dev --no-audit --no-fund && node -e "require('./src/forms'); require('./src/views')"
}

# Everything runs inside main() so bash has read the whole file before a git
# reset can replace it.
main "$@"
exit $?
