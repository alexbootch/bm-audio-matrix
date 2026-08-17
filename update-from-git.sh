#!/usr/bin/env bash
set -Eeuo pipefail

if [[ ${EUID} -ne 0 ]]; then
  echo "Run this updater with: sudo bash update-from-git.sh"
  exit 1
fi

APP_DIR="/opt/bm-audio-matrix"
if [[ ! -d "$APP_DIR/.git" ]]; then
  echo "Git checkout was not found in $APP_DIR. Install from Git first."
  exit 1
fi

echo "Downloading updates..."
git -C "$APP_DIR" pull --ff-only

echo "Building and restarting BM Audio Matrix..."
cd "$APP_DIR"
docker compose up -d --build

echo "Update complete."
