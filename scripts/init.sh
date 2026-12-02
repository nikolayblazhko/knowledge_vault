#!/usr/bin/env sh
set -eu

cd "$(dirname "$0")/.."

if [ -f .env ]; then
  echo ".env уже существует — ничего не меняю."
  exit 0
fi

random_hex() {
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex 32
  else
    head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n'
  fi
}

git_sha=$(git rev-parse --short HEAD 2>/dev/null || echo dev)

cat > .env <<EOF
POSTGRES_USER=vault
POSTGRES_PASSWORD=$(random_hex)
POSTGRES_DB=vault
SESSION_SECRET=$(random_hex)
ENCRYPTION_KEY=$(random_hex)
COOKIE_SECURE=false
ALLOWED_ORIGINS=http://localhost:8080
APP_PORT=8080
HTTPS_PORT=443
VAULT_SITE_ADDRESS=:80
APP_VERSION=0.5.0-beta.1
GIT_SHA=$git_sha
EOF

chmod 600 .env
echo "Создан .env с новыми секретами."
echo "Дальше: docker compose up -d --build"
