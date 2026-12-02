# Vault

[![CI](https://github.com/nikolayblazhko/knowledge_vault/actions/workflows/ci.yml/badge.svg)](https://github.com/nikolayblazhko/knowledge_vault/actions/workflows/ci.yml)

**Текущая версия:** `v0.5.0-beta.1` — первая устанавливаемая бета.

База знаний, которая живёт в git: заметки — обычные markdown-файлы в репозитории, каждое
сохранение — коммит, а Postgres хранит только индекс и его можно пересобрать из репозитория.

![Интерфейс Vault](docs/preview.png)

## Быстрый старт (Docker)

```bash
./scripts/init.sh          # создаст .env со случайными секретами
docker compose up -d --build
```

Подробная установка на сервер (вручную или через Ansible), HTTPS, бэкапы и обновления —
в [INSTALL.md](INSTALL.md).

Откройте <http://localhost:8080>, зарегистрируйтесь и вставьте ссылку на репозиторий —
или создайте новый, если репозитория пока нет.

Порт меняется через `APP_PORT` в `.env`. HTTPS через Caddy по домену, бэкапы и обновления —
в [INSTALL.md](INSTALL.md); чек-лист приёмки беты — в [BETA-RELEASE.md](BETA-RELEASE.md).

## Подключение репозитория

Главный сценарий: вставили ссылку — приложение само проверило доступ, склонировало
репозиторий, проиндексировало заметки и открыло их.

| Что вставляем | Как понимается |
|---|---|
| `https://github.com/you/notes.git` | HTTPS-репозиторий |
| `you/notes` | сокращение для `https://github.com/you/notes.git` |
| `https://git.example.com/team/kb` | GitLab, Gitea, Forgejo, любой git по HTTPS |
| `git@github.com:you/notes.git` | SSH (scp-синтаксис) |
| `ssh://git@host:2222/team/kb.git` | SSH с явным портом |
| `file:///srv/repos/kb.git` | локальный репозиторий на сервере |

- **Публичный репозиторий** подключается без токена.
- **Приватный** — с токеном: для GitHub это PAT с правом `repo`, для Gitea/GitLab —
  personal access token. Токен хранится в базе в зашифрованном виде (AES-256-GCM),
  не попадает в URL и в `.git/config`.
- Повторное подключение того же репозитория в пространстве — `409`.

### SSH

Для `git@…` токен не нужен: приложение создаёт отдельный ed25519 deploy-ключ для этого
vault и показывает публичную часть с отпечатком. Добавьте ключ в настройках репозитория
(GitHub → Settings → SSH and GPG keys, GitLab → Preferences → SSH Keys, Gitea → Settings →
SSH Keys), вернитесь и нажмите «Проверить доступ».

- Приватная часть шифруется AES-256-GCM и никогда не отдаётся в API.
- Host key запоминается при первом контакте (`$DATA_DIR/known_hosts`, TOFU). Строгий режим —
  `SSH_STRICT_HOST_KEY_CHECKING=yes`: неизвестный хост будет отвергнут.
- Неподключённые vault скрыты из списка, отменяются кнопкой и вычищаются через сутки.
- Один ключ на vault: отзыв ключа в настройках репозитория отключает push, но не ломает
  локальные коммиты — они останутся в рабочей копии.
- Ошибки доступа, отсутствующий репозиторий и недоступный хост возвращаются
  человеческими сообщениями, а не сырым stderr git.

После подключения кнопка синхронизации делает `git pull --rebase --autostash` и
переиндексирует vault. Сохранение заметки пишет файл, индексирует его, коммитит
(`note: <заголовок>` + трейлеры `Note-Id` и `Edited-By`) и пушит в remote.
Если push не удался — коммит остаётся локально, а статус в интерфейсе меняется на
«Есть локальные коммиты».

## Что уже работает

- Локальная авторизация (email + пароль, scrypt), сессии в httpOnly cookie, роли в схеме.
- Workspace и vault, создание пустого репозитория или подключение существующего.
- Дерево файлов, вкладки, чтение Markdown, live preview и Source, сохранение с etag-защитой.
- Live preview на CodeMirror 6: заголовки, жирный/курсив, инлайн-код, ссылки и wiki-ссылки,
  чекбоксы, цитаты и блоки кода; разметка видна только в строке с курсором.
- Коммит на сохранение, push в remote, история коммитов, ручная синхронизация.
- История: список коммитов, diff по файлу и восстановление версии новым коммитом.
- Полнотекстовый поиск: Postgres FTS (`russian` + `english`) плюс `pg_trgm` по заголовкам.
- Wiki-ссылки `[[…]]`, относительные ссылки на `.md`, картинки через `/raw`.
- Live preview: frontmatter и таблицы рендерятся блоками, callouts подсвечиваются,
  `[[` дополняет ссылки по заметкам vault'а.
- Структура vault: папки, переименование по F2, drag&drop, удаление; ссылки внутри заметок
  обновляются автоматически.
- Поиск-дропдаун в шапке, `⌘O` — быстрый переход по заметкам, `⌘P` — палитра команд.
- Настройки: профиль и пароль, акцент/плотность/шрифт, режим редактора, версия и коммит.
- Параметры vault — отдельный диалог из левой панели: имя, remote, ветка, SSH-ключ,
  отключение remote и удаление vault.
- Правая панель «Контекст»: обратные ссылки, упоминания без ссылки и оглавление заметки
  с переходом к заголовку.
- Автосохранение черновиков: восстановление после перезагрузки, защита от закрытия вкладки
  и откат к серверной версии.
- Вкладки восстанавливаются после перезагрузки, перетаскиваются и закрываются средней кнопкой.
- Вложения: загрузка файла, коммит `attach: …` и вставка markdown в позицию курсора.
- Распределённые блокировки на advisory-локах Postgres: несколько реплик API могут писать
  в один vault, конфликтующие записи ждут и не ломают git.
- Очередь push в Postgres: сохранение отвечает сразу, задачи обрабатывает воркер с ретраями,
  статус в интерфейсе меняется с «Отправляю…» на «Синхронизировано».
- Фильтр дерева «.md»: скрывает вложения и служебные папки, настройка запоминается.
- Установка: ручной сценарий и Ansible, бэкапы и восстановление, обновление одной командой,
  HTTPS через Caddy по домену.
- Подключение по HTTPS (токен) и SSH (deploy-ключ), аудит действий, защита от path traversal.

![Live preview](docs/live.png)

![История и diff](docs/history.png)

Проверено: API-сценарии (регистрация → vault → чтение → правка → коммит → push → поиск →
конфликт версий → SSH-key flow → история → вложения → очередь push с ретраями), интерфейс
в headless Chrome и
Docker-стек: `docker compose up`, миграции, SPA за Caddy, генерация SSH-ключей и git внутри
контейнера.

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
| `SSH_STRICT_HOST_KEY_CHECKING` | `accept-new` | `yes` — отвергать неизвестный host key |
| `VAULT_LOCK_TIMEOUT_MS` | `15000` | сколько ждать блокировку vault'а, потом `423` |
| `RUN_JOBS` | `true` | `false` — не запускать обработчик очереди в этом процессе |

## Структура

```
apps/api            Fastify + pg, git через execFile, миграции SQL
apps/web            React 19 + Vite, CodeMirror 6 (live preview и source)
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
  known_hosts             запомненные host key (TOFU), 0600
  git-askpass.sh          helper для токена, 0700
  git-ssh.sh              обёртка ssh с ключом vault'а, 0700
  tmp/                    временные файлы ключей на время git-операции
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
| POST | `/api/vaults/:id/connect` | проверить ключ и клонировать после SSH-настройки |
| GET | `/api/vaults/:id/ssh-key` | публичный ключ и отпечаток для настройки |
| DELETE | `/api/vaults/:id` | отменить неподключённый vault |
| GET | `/api/vaults/:id/tree` | дерево файлов |
| GET | `/api/vaults/:id/note?path=` | заметка (body, content, etag) |
| PUT | `/api/vaults/:id/note` | сохранить, проверив `etag` |
| POST | `/api/vaults/:id/note` | создать заметку |
| POST | `/api/vaults/:id/attachment` | загрузить вложение (multipart, до 25 МБ) |
| GET | `/api/vaults/:id/commits` | история vault |
| GET | `/api/vaults/:id/commits/:sha?path=` | diff коммита, опционально по файлу |
| GET | `/api/vaults/:id/note/history?path=` | коммиты, затрагивающие заметку |
| POST | `/api/vaults/:id/note/restore` | восстановить версию файла новым коммитом |
| GET | `/api/vaults/:id/search?q=` | поиск |
| GET | `/api/vaults/:id/raw?path=` | файл (картинки, вложения) |

## Безопасность

- Пароли — scrypt (N=16384), сравнение через `timingSafeEqual`.
- Сессия — случайный токен в httpOnly/SameSite=Lax cookie, в базе только SHA-256.
- State-changing запросы проверяют `Origin`; API принимает только JSON.
- Токены и приватные SSH-ключи шифруются AES-256-GCM ключом из `ENCRYPTION_KEY`; при git-операции
  ключ существует только как файл 0600 в `$DATA_DIR/tmp` и удаляется сразу после.
- Пути нормализуются и проверяются на выход за пределы vault, `.git` недоступен.
- Файлы из `/raw` отдаются с `Content-Security-Policy: sandbox`; небезопасные типы (например SVG)
  принудительно скачиваются, а не открываются inline.
- Git вызывается через `execFile` с массивом аргументов, без shell-интерполяции.

## Дальше по плану

M1 закрыт: live preview, история, вложения, advisory-локи, очередь push и фильтр дерева.
Детальный план M1.5–M4 — в [ROADMAP.md](ROADMAP.md), состав установочной беты и инструкция
по развёртыванию — в [BETA-PLAN.md](BETA-PLAN.md).
M4 — share-ссылки, экспорт, публикация, импорт Obsidian, PWA.

Подробности и оценки — в [CONCEPT.md](CONCEPT.md).
