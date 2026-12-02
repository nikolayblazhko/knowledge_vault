# Vault

База знаний, которая живёт в git: заметки — обычные markdown-файлы в репозитории, каждое
сохранение — коммит, а Postgres хранит только индекс и его можно пересобрать из репозитория.

![Интерфейс Vault](docs/preview.png)

## Быстрый старт (Docker)

```bash
./scripts/init.sh          # создаст .env со случайными секретами
docker compose up -d --build
```

Откройте <http://localhost:8080>, зарегистрируйтесь и вставьте ссылку на репозиторий —
или создайте новый, если репозитория пока нет.

Порт меняется через `APP_PORT` в `.env`, для HTTPS поставьте перед Caddy reverse proxy
и включите `COOKIE_SECURE=true`.

## Подключение репозитория

Главный сценарий: вставили ссылку — приложение само проверило доступ, склонировало
репозиторий, проиндексировало заметки и открыло их.

| Что вставляем | Как понимается |
|---|---|
| `https://github.com/you/notes.git` | HTTPS-репозиторий |
| `you/notes` | сокращение для `https://github.com/you/notes.git` |
| `https://git.example.com/team/kb` | GitLab, Gitea, Forgejo, любой git по HTTPS |
| `file:///srv/repos/kb.git` | локальный репозиторий на сервере |

- **Публичный репозиторий** подключается без токена.
- **Приватный** — с токеном: для GitHub это PAT с правом `repo`, для Gitea/GitLab —
  personal access token. Токен хранится в базе в зашифрованном виде (AES-256-GCM),
  не попадает в URL и в `.git/config`.
- SSH пока не поддерживается: при попытке подключить `git@…` API вернёт подсказку.
- Повторное подключение того же репозитория в пространстве — `409`.
- Ошибки доступа, отсутствующий репозиторий и недоступный хост возвращаются
  человеческими сообщениями, а не сырым stderr git.

После подключения кнопка синхронизации делает `git pull --rebase --autostash` и
переиндексирует vault. Сохранение заметки пишет файл, индексирует его, коммитит
(`note: <заголовок>` + трейлеры `Note-Id` и `Edited-By`) и пушит в remote.
Если push не удался — коммит остаётся локально, а статус в интерфейсе меняется на
«Есть локальные коммиты».

## Что уже работает (M0)

- Локальная авторизация (email + пароль, scrypt), сессии в httpOnly cookie, роли в схеме.
- Workspace и vault, создание пустого репозитория или подключение существующего.
- Дерево файлов, вкладки, чтение markdown, режим Source и сохранение с etag-защитой.
- Коммит на сохранение, push в remote, история коммитов, ручная синхронизация.
- Полнотекстовый поиск: Postgres FTS (`russian` + `english`) плюс `pg_trgm` по заголовкам.
- Wiki-ссылки `[[…]]`, относительные ссылки на `.md`, картинки через `/raw`.
- Аудит действий в `audit_log`, шифрование токенов, защита от path traversal.

Проверено локально: API-сценарии (регистрация → vault → чтение → правка → коммит → push →
поиск → конфликт версий) и интерфейс в headless Chrome. Docker-образы в этом окружении
не собирались: здесь нет Docker, первый `docker compose up` стоит прогнать на вашей машине.

## Локальная разработка

Нужны Node.js 20.11+, PostgreSQL 16+ и git.

```bash
npm install

# база (пример)
createuser vault --pwprompt
createdb -O vault vault

npm run dev:api     # http://localhost:3000
npm run dev:web     # http://localhost:5173, /api проксируется на 3000
```

`.env` для локального запуска не обязателен: в development-режиме подставляются
безопасные значения по умолчанию. Для production секреты обязательны.

```bash
npm run typecheck   # tsc для API и web
npm run build       # dist API + статика web
```

### Переменные окружения

| Переменная | По умолчанию | Назначение |
|---|---|---|
| `PORT` | `3000` | порт API |
| `DATABASE_URL` | `postgres://vault:vault@localhost:5432/vault` | Postgres |
| `DATA_DIR` | `./data` | репозитории и служебные файлы |
| `SESSION_SECRET` | dev-значение | подпись cookie (в production обязателен) |
| `ENCRYPTION_KEY` | dev-значение | шифрование токенов (в production обязателен) |
| `COOKIE_SECURE` | `false` | `true` при HTTPS |
| `ALLOWED_ORIGINS` | пусто | дополнительные Origin через запятую |
| `MAX_REPO_SIZE_MB` | `4096` | зарезервировано под лимит клона |

## Структура

```
apps/api            Fastify + pg, git через execFile, миграции SQL
apps/web            React 19 + Vite, CodeMirror ещё нет — M1
docker/             Dockerfile'ы и Caddyfile
scripts/init.sh     генерация .env
mockup/             статический макет интерфейса (дизайн-референс)
docs/               скриншоты
CONCEPT.md          архитектура, дорожная карта, риски
```

Данные на диске:

```
$DATA_DIR/
  repos/<vaultId>/        рабочая копия репозитория (источник правды)
  git-askpass.sh          одноразовый helper для токена, 0700
```

## API

| Метод | Путь | Назначение |
|---|---|---|
| POST | `/api/auth/register` | регистрация, создаёт личное пространство |
| POST | `/api/auth/login` | вход |
| POST | `/api/auth/logout` | выход |
| GET | `/api/me` | пользователь и пространства |
| GET | `/api/vaults` | список vault'ов |
| POST | `/api/vaults` | подключить репозиторий или создать новый |
| GET | `/api/vaults/:id` | vault, статус git, последние коммиты |
| POST | `/api/vaults/:id/sync` | pull + переиндексация |
| GET | `/api/vaults/:id/tree` | дерево файлов |
| GET | `/api/vaults/:id/note?path=` | заметка (body, content, etag) |
| PUT | `/api/vaults/:id/note` | сохранить, проверив `etag` |
| POST | `/api/vaults/:id/note` | создать заметку |
| GET | `/api/vaults/:id/commits` | история |
| GET | `/api/vaults/:id/search?q=` | поиск |
| GET | `/api/vaults/:id/raw?path=` | файл (картинки, вложения) |

## Безопасность

- Пароли — scrypt (N=16384), сравнение через `timingSafeEqual`.
- Сессия — случайный токен в httpOnly/SameSite=Lax cookie, в базе только SHA-256.
- State-changing запросы проверяют `Origin`; API принимает только JSON.
- Токены git шифруются AES-256-GCM ключом из `ENCRYPTION_KEY`.
- Пути нормализуются и проверяются на выход за пределы vault, `.git` недоступен.
- Git вызывается через `execFile` с массивом аргументов, без shell-интерполяции.

## Дальше по плану

M1 — live preview в CodeMirror, блокировки на Redis, отдельный worker и очередь коммитов.
M2 — обратные ссылки, граф, теги, свойства, шаблоны.
M3 — собственный хостинг репозиториев, ветки и review-flow, OIDC/SSO, админка.
M4 — share-ссылки, экспорт, публикация, импорт Obsidian, PWA.

Подробности и оценки — в [CONCEPT.md](CONCEPT.md).
