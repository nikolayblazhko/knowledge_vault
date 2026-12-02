#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
BACKUP_DIR="${1:-/var/backups/vault}"

if [ ! -f .env ]; then
  echo "Нет .env — сначала выполните ./scripts/init.sh" >&2
  exit 1
fi

set_env() {
  key="$1"; value="$2"
  if grep -q "^$key=" .env; then
    sed -i "s#^$key=.*#$key=$value#" .env
  else
    printf '\n%s=%s\n' "$key" "$value" >> .env
  fi
}

echo "Бэкап перед обновлением…"
./scripts/backup.sh "$BACKUP_DIR"

echo "Обновляю код…"
git pull --ff-only

VERSION="$(sed -n 's/.*"version": "\([^"]*\)".*/\1/p' package.json | head -1)"
SHA="$(git rev-parse --short HEAD)"
set_env APP_VERSION "$VERSION"
set_env GIT_SHA "$SHA"

echo "Пересобираю и перезапускаю ($VERSION, $SHA)…"
docker compose up -d --build

# shellcheck disable=SC1091
set -a; . ./.env; set +a
PORT="${APP_PORT:-8080}"

for _ in $(seq 1 90); do
  if curl -fsS "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1; then
    echo "Обновление успешно. Версия: $(curl -fsS "http://127.0.0.1:$PORT/api/version")"
    docker compose ps
    exit 0
  fi
  sleep 2
done

echo "Обновление не подняло стек. Логи: docker compose logs api" >&2
echo "Откат: docker compose down, затем ./scripts/restore.sh <последний бэкап> --yes" >&2
exit 1
