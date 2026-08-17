#!/usr/bin/env bash
set -Eeuo pipefail

if [[ ${EUID} -ne 0 ]]; then
  echo "Run this installer with: sudo bash install-ubuntu.sh"
  exit 1
fi

SOURCE_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
APP_DIR="/opt/bm-audio-matrix"
ENV_BACKUP=""

cleanup() {
  [[ -n "$ENV_BACKUP" && -f "$ENV_BACKUP" ]] && rm -f "$ENV_BACKUP"
}
trap cleanup EXIT

echo ""
echo "BM Audio Matrix installer"
echo "========================="
echo ""

if ! command -v docker >/dev/null 2>&1 || ! docker compose version >/dev/null 2>&1; then
  echo "Installing Docker Engine..."
  apt-get update
  apt-get install -y ca-certificates curl
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc

  cat > /etc/apt/sources.list.d/docker.sources <<EOF
Types: deb
URIs: https://download.docker.com/linux/ubuntu
Suites: $(. /etc/os-release && echo "${UBUNTU_CODENAME:-$VERSION_CODENAME}")
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: /etc/apt/keyrings/docker.asc
EOF

  apt-get update
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi

systemctl enable --now docker

if ! command -v git >/dev/null 2>&1; then
  echo "Installing Git..."
  apt-get update
  apt-get install -y git
fi

if [[ -f "$APP_DIR/backend/.env" ]]; then
  ENV_BACKUP="$(mktemp)"
  cp "$APP_DIR/backend/.env" "$ENV_BACKUP"
fi

echo "Installing application files..."
mkdir -p "$APP_DIR"
tar --exclude='./backend/node_modules' \
    --exclude='./frontend/node_modules' \
    --exclude='./frontend/dist' \
    --exclude='./backend/.env' \
    -C "$SOURCE_DIR" -cf - . | tar -C "$APP_DIR" -xf -

if [[ -n "$ENV_BACKUP" ]]; then
  cp "$ENV_BACKUP" "$APP_DIR/backend/.env"
  echo "Existing administrator settings were kept."
else
  echo ""
  read -r -p "Administrator username [admin]: " ADMIN_USERNAME
  ADMIN_USERNAME="${ADMIN_USERNAME:-admin}"

  while true; do
    read -r -s -p "Administrator password: " ADMIN_PASSWORD
    echo ""
    read -r -s -p "Repeat password: " ADMIN_PASSWORD_REPEAT
    echo ""
    if [[ -n "$ADMIN_PASSWORD" && "$ADMIN_PASSWORD" == "$ADMIN_PASSWORD_REPEAT" ]]; then
      break
    fi
    echo "Passwords are empty or do not match. Please try again."
  done

  SESSION_SECRET="$(head -c 48 /dev/urandom | base64 | tr -d '\n')"
  cat > "$APP_DIR/backend/.env" <<EOF
ADMIN_USERNAME=$ADMIN_USERNAME
ADMIN_PASSWORD=$ADMIN_PASSWORD
SESSION_SECRET=$SESSION_SECRET
EOF
  chmod 600 "$APP_DIR/backend/.env"
fi

echo "Building and starting BM Audio Matrix..."
cd "$APP_DIR"
docker compose up -d --build

SERVER_IP="$(hostname -I | awk '{print $1}')"
echo ""
echo "Installation complete."
echo "Open: http://${SERVER_IP}:8080"
echo "The application will start automatically after server reboot."
