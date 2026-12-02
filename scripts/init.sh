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

cat > .env <<EOF
POSTGRES_USER=vault
POSTGRES_PASSWORD=$(random_hex)
POSTGRES_DB=vault
SESSION_SECRET=$(random_hex)
ENCRYPTION_KEY=$(random_hex)
COOKIE_SECURE=false
ALLOWED_ORIGINS=http://localhost:8080
APP_PORT=8080
EOF

chmod 600 .env
echo "Создан .env с новыми секретами."
echo "Дальше: docker compose up -d --build"
