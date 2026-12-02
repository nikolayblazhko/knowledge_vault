#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
ARCHIVE="${1:-}"
ASSUME_YES="${2:-}"

if [ -z "$ARCHIVE" ] || [ ! -f "$ARCHIVE" ]; then
  echo "Использование: ./scripts/restore.sh /path/to/vault-YYYY-MM-DDTHH-MM-SS.tar.gz [--yes]" >&2
  exit 1
fi

if [ -f "$ARCHIVE.sha256" ]; then
  echo "Проверяю контрольную сумму…"
  (cd "$(dirname "$ARCHIVE")" && sha256sum -c "$(basename "$ARCHIVE").sha256")
fi

if [ "$ASSUME_YES" != "--yes" ]; then
  echo "Восстановление заменит базу и все репозитории текущего стека."
  printf "Введите 'restore', чтобы продолжить: "
  read -r ANSWER
  [ "$ANSWER" = "restore" ] || { echo "Отменено."; exit 1; }
fi

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

tar -xzf "$ARCHIVE" -C "$WORK"
[ -f "$WORK/db.sql" ] || { echo "В архиве нет db.sql" >&2; exit 1; }
[ -f "$WORK/vault-data.tar.gz" ] || { echo "В архиве нет vault-data.tar.gz" >&2; exit 1; }

if [ ! -f .env ]; then
  if [ -f "$WORK/env.backup" ]; then
    cp "$WORK/env.backup" .env
    chmod 600 .env
    echo "Восстановлен .env из архива (секреты должны совпадать с БД)."
  else
    echo "Нет .env и в архиве нет env.backup — восстановите .env вручную." >&2
    exit 1
  fi
elif [ -f "$WORK/env.backup" ] && ! cmp -s .env "$WORK/env.backup"; then
  echo "Внимание: .env отличается от архивного. Если токены не расшифруются — используйте env.backup." >&2
fi

# shellcheck disable=SC1091
set -a; . ./.env; set +a
DB_USER="${POSTGRES_USER:-vault}"
DB_NAME="${POSTGRES_DB:-vault}"

echo "Останавливаю API и web…"
docker compose stop api web >/dev/null

echo "Восстанавливаю базу…"
docker compose exec -T db psql -v ON_ERROR_STOP=1 -U "$DB_USER" -d postgres \
  -c "drop database if exists \"$DB_NAME\" with (force);" >/dev/null
docker compose exec -T db psql -v ON_ERROR_STOP=1 -U "$DB_USER" -d postgres \
  -c "create database \"$DB_NAME\";" >/dev/null
docker compose exec -T db psql -v ON_ERROR_STOP=1 -U "$DB_USER" -d "$DB_NAME" < "$WORK/db.sql" >/dev/null

echo "Восстанавливаю репозитории…"
docker compose run --rm -T --entrypoint sh api -c \
  'find /data -mindepth 1 -delete && tar -xzf - -C /data' < "$WORK/vault-data.tar.gz"

echo "Запускаю стек…"
docker compose up -d

PORT="${APP_PORT:-8080}"
for _ in $(seq 1 60); do
  if curl -fsS "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1; then
    echo "Готово. Версия: $(curl -fsS "http://127.0.0.1:$PORT/api/version")"
    exit 0
  fi
  sleep 2
done

echo "Стек не поднялся за 120 секунд. Проверьте: docker compose logs api" >&2
exit 1
