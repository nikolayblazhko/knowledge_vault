#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
BACKUP_DIR="${1:-/var/backups/vault}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
STAMP="$(date +%Y-%m-%dT%H-%M-%S)"
ARCHIVE="$BACKUP_DIR/vault-$STAMP.tar.gz"

if [ ! -f .env ]; then
  echo "Нет .env — сначала выполните ./scripts/init.sh" >&2
  exit 1
fi

# shellcheck disable=SC1091
set -a; . ./.env; set +a

if ! docker compose ps --status running --services | grep -qx api; then
  echo "API не запущен. Поднимите стек: docker compose up -d" >&2
  exit 1
fi

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
chmod 700 "$WORK"

echo "Дамп базы…"
docker compose exec -T db pg_dump \
  -U "${POSTGRES_USER:-vault}" \
  -d "${POSTGRES_DB:-vault}" \
  --no-owner --clean --if-exists > "$WORK/db.sql"

echo "Архив репозиториев…"
docker compose exec -T api tar -czf - --exclude=./tmp -C /data . > "$WORK/vault-data.tar.gz"

cp .env "$WORK/env.backup"
chmod 600 "$WORK/env.backup"

tar -czf "$ARCHIVE" -C "$WORK" db.sql vault-data.tar.gz env.backup
chmod 600 "$ARCHIVE"
sha256sum "$ARCHIVE" > "$ARCHIVE.sha256"
chmod 600 "$ARCHIVE.sha256"

find "$BACKUP_DIR" -maxdepth 1 -name 'vault-*.tar.gz' -type f -mtime +"$RETENTION_DAYS" -delete
find "$BACKUP_DIR" -maxdepth 1 -name 'vault-*.sha256' -type f -mtime +"$RETENTION_DAYS" -delete

SIZE="$(du -h "$ARCHIVE" | cut -f1)"
echo "Готово: $ARCHIVE ($SIZE)"
echo "Проверка: sha256sum -c $(basename "$ARCHIVE").sha256"
