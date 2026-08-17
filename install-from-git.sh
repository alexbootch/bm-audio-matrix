#!/usr/bin/env bash
set -Eeuo pipefail

if [[ ${EUID} -ne 0 ]]; then
  echo "Run this installer with: sudo bash install-from-git.sh <repository-url>"
  exit 1
fi

REPOSITORY_URL="${1:-}"
if [[ -z "$REPOSITORY_URL" ]]; then
  read -r -p "Git repository URL: " REPOSITORY_URL
fi
if [[ -z "$REPOSITORY_URL" ]]; then
  echo "Repository URL is required."
  exit 1
fi

if ! command -v git >/dev/null 2>&1; then
  apt-get update
  apt-get install -y git
fi

WORK_DIR="$(mktemp -d)"
cleanup() { rm -rf "$WORK_DIR"; }
trap cleanup EXIT

echo "Downloading application source..."
git clone --depth 1 "$REPOSITORY_URL" "$WORK_DIR/BMAudioMatrix"
cd "$WORK_DIR/BMAudioMatrix"
bash ./install-ubuntu.sh
