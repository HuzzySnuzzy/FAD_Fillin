#!/bin/bash
# FAD site install script.
# Pterodactyl runs this in a temporary container with the server's folder mounted at /mnt/server.
# It only touches the site's own server folder. data/ and .env are kept on reinstall.
set -euo pipefail

REPO="${GIT_REPO:-https://github.com/HuzzySnuzzy/FAD_Fillin}"
BRANCH="${GIT_BRANCH:-main}"

apt-get update -qq
apt-get install -y -qq git ca-certificates > /dev/null

cd /mnt/server
git config --global --add safe.directory /mnt/server

if [ -d .git ]; then
  echo "Updating the FAD site from ${REPO} (${BRANCH})"
  git remote set-url origin "${REPO}"
  git fetch --depth 1 origin "${BRANCH}"
  git reset --hard FETCH_HEAD
else
  echo "Downloading the FAD site from ${REPO} (${BRANCH})"
  rm -rf /tmp/fad
  git clone --depth 1 --branch "${BRANCH}" "${REPO}" /tmp/fad
  cp -a /tmp/fad/. /mnt/server/
fi

rm -f .fad-update-failed
npm ci --omit=dev --no-audit --no-fund
mkdir -p data/branding

echo "FAD site installed. Fill in the Startup variables, then start the server."
