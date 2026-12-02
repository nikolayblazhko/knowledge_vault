# v0.5.0-beta.1 — релиз-кандидат

**Дата:** 2 декабря 2026
**Тип:** первая устанавливаемая бета
**Тег:** `v0.5.0-beta.1`

Бета собирается из `main` и ставится на чистый Ubuntu-сервер по [INSTALL.md](INSTALL.md)
вручную или через Ansible. Данные хранятся в git-репозитории; Postgres — только индекс.

## Что входит

- Вход по email и паролю, workspace и vault, HTTPS/SSH-репозитории, SSH deploy-ключи.
- Дерево файлов с папками, переименованием, drag&drop, удалением и обновлением ссылок.
- Reading / Live / Source, frontmatter, таблицы, callouts, автодополнение `[[`.
- История версий с diff и восстановлением, вложения, очередь push с ретраями.
- Поиск-дропдаун, `⌘O`, палитра команд `⌘P`.
- Правая панель: структура заметки и связи (backlinks + упоминания).
- Настройки пользователя (`⌘,`) и отдельные настройки vault.
- Автосохранение черновиков, восстановление, защита от закрытия грязной вкладки.
- Установка, HTTPS через Caddy, бэкапы, восстановление, обновление, Ansible-плейбук.

## Проверено локально

- `npm run typecheck` — без ошибок.
- `npm run build` — API и SPA собираются.
- `docker compose config` — конфигурация валидна для локального и доменного режимов.
- Caddyfile валиден в режимах `:80` и `домен` (проверено `caddy validate`).
- Ansible playbook проходит `--syntax-check`.
- API-сценарии на локальном Postgres: вход, vault, заметки, поиск, история, вложения,
  очередь push, структура и переименование ссылок, настройки, backlinks и упоминания.
- UI-сценарии в headless Chrome: live preview, структура, поиск, настройки, панель контекста,
  черновики. Ошибок в консоли нет.
- `scripts/smoke.sh` против локального стека: health, version, UI — 200.

## Что нужно проверить на сервере (Docker)

Процессу-агенту закрыт Docker-сокет, поэтому финальный прогон контейнеров — за тобой.

### 1. Чистая установка

```bash
sudo apt update && sudo apt install -y ca-certificates curl git
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker "$USER" && newgrp docker

git clone git@github.com:nikolayblazhko/knowledge_vault.git /opt/vault
cd /opt/vault
./scripts/init.sh
nano .env
docker compose up -d --build
./scripts/smoke.sh
```

Ожидаемо: `docker compose ps` — сервисы healthy, `smoke.sh` печатает версию
`0.5.0-beta.1` и `Smoke OK`.

### 2. Сценарий в интерфейсе

1. Зарегистрировать первый аккаунт.
2. Создать локальный vault или подключить репозиторий.
3. Создать папку и заметку в ней, переименовать заметку — проверить, что ссылки обновились.
4. Переключиться в Live, добавить frontmatter, таблицу, callout.
5. Написать текст, подождать 2 секунды, перезагрузить страницу — должен появиться баннер
   восстановления черновика.
6. Сохранить, открыть историю, восстановить версию.
7. Найти заметку через `⌘K` и `⌘O`.
8. Открыть правую панель: структура и обратные ссылки.
9. В настройках сменить акцент, режим редактора и проверить после перезагрузки.
10. Открыть настройки vault из левой панели, синхронизировать.

### 3. Бэкап и восстановление

```bash
./scripts/backup.sh /var/backups/vault
ls -lh /var/backups/vault
# На тестовом стенде:
docker compose down
docker volume rm vault_pgdata vault_vault-data
./scripts/restore.sh /var/backups/vault/vault-<timestamp>.tar.gz --yes
./scripts/smoke.sh
```

Проверить: заметки, история, настройки и вложения на месте.

### 4. Обновление

```bash
cd /opt/vault
./scripts/update.sh
```

### 5. HTTPS (если есть домен)

```dotenv
APP_PORT=80
HTTPS_PORT=443
VAULT_SITE_ADDRESS=vault.example.com
COOKIE_SECURE=true
ALLOWED_ORIGINS=https://vault.example.com
```

```bash
docker compose up -d
curl -I https://vault.example.com
```

## Известные ограничения беты

- Один workspace на сервер; приглашения и роли в интерфейсе появятся в M3.
- Регистрация открыта; отключение — в админ-панели (M3).
- Email изменить нельзя, удалить аккаунт из UI нельзя.
- Черновики живут в `localStorage` браузера, между устройствами не синхронизируются.
- Нет графа, тегов, свойств, шаблонов и daily notes — это M2.5.
- Нет мобильного drawer; на экранах ≤700 px сайдбар скрыт.
- LFS для вложений не включён, лимит файла — 25 МБ.
- Воркер push работает внутри процесса API, отдельного контейнера нет.
- Несколько API на разных хостах требуют общего хранилища репозиториев.
- В `v0.5.0-beta.1` была только тёмная тема; в main уже есть светлая и режим «Система».

## Откат

```bash
cd /opt/vault
docker compose down
./scripts/restore.sh /var/backups/vault/<последний архив> --yes
git checkout <предыдущий тег>
./scripts/update.sh
```

## После релиза

Ближайшие улучшения — в [UI-IDEAS.md](UI-IDEAS.md): восстановление вкладок, вставка изображений,
backlink к строке, мобильный drawer, светлая тема, split view. Дальше M2.5 и M3 по
[ROADMAP.md](ROADMAP.md).
