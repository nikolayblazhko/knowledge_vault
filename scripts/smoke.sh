#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

if [ -f .env ]; then
  # shellcheck disable=SC1091
  set -a; . ./.env; set +a
else
  echo "Нет .env — использую переменные окружения и значения по умолчанию" >&2
fi

PORT="${APP_PORT:-8080}"
BASE="${BASE_URL:-http://127.0.0.1:$PORT}"

if [ "${SMOKE_SKIP_COMPOSE:-0}" != "1" ]; then
  echo "== compose =="
  docker compose ps
  echo
fi

echo
echo "== health =="
curl -fsS "$BASE/api/health"
echo

echo "== version =="
curl -fsS "$BASE/api/version"
echo

echo "== ui =="
curl -fsS -o /dev/null -w "index: %{http_code}\n" "$BASE/"

echo
echo "Smoke OK"
