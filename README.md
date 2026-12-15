# Vault

[![CI](https://github.com/nikolayblazhko/knowledge_vault/actions/workflows/ci.yml/badge.svg)](https://github.com/nikolayblazhko/knowledge_vault/actions/workflows/ci.yml)

**Self-hosted база знаний, где заметки остаются markdown-файлами в git.**

Vault — веб-интерфейс к обычному git-репозиторию: каждое сохранение создаёт коммит, историю
можно посмотреть и откатить, а файлы — открыть в Obsidian, VS Code или любом другом редакторе.
Postgres хранит только поисковый индекс, его можно пересобрать из репозитория.

> **Статус:** `v0.8.0-beta.1` — публичная бета. Устанавливается на свой сервер через
> Docker Compose, обновляется скриптом, умеет HTTPS, бэкапы и восстановление. Администратор
> задаёт правила регистрации и паролей, видит журнал аудита и включает бэкапы по расписанию.
> Известные ограничения перечислены [ниже](#ограничения-беты).

![Главная страница Vault](docs/screenshots/home.png)

## Зачем

- **Нет vendor lock-in.** Заметки — `.md` в вашем репозитории, а не в чужом облаке.
- **Git как история и синхронизация.** Коммит на каждое сохранение, diff, откат и бэкап уже есть.
- **Свой сервер.** Docker Compose, Caddy, Postgres; никаких внешних сервисов, кроме git-remote.
- **Удобно каждый день.** Live preview, вкладки, поиск, обратные ссылки, split view и тёмная
  или светлая тема.

## Возможности

### Редактор

- Три режима: **Reading**, **Live** (разметка видна только в активной строке) и **Source**.
- Markdown-панель в Live/Source: заголовки, жирный/курсив/код, списки, чек-лист, цитата,
  код-блок, таблица, разделитель, ссылка и вложение. Плюс плавающая панель по выделению.
- Frontmatter и таблицы в Live как блоки, callouts, автодополнение `[[wiki-ссылок]]`.
- Вставка изображений из буфера, вложения до 25 МБ, лайтбокс, копирование код-блоков.
- Автосохранение черновиков в браузере, восстановление после перезагрузки и защита от
  случайного закрытия вкладки.

### Навигация и связи

- Дерево файлов с папками, переименованием (F2), drag&drop и удалением.
- Вкладки переживают перезагрузку, перетаскиваются и закрываются через контекстное меню.
- Поиск `Ctrl+K`, быстрый переход `Ctrl+O`, палитра команд `Ctrl+P`.
- «Обзор», каталог всех страниц, избранное, маршруты-инструкции и состояние базы.
- Правая панель: обратные ссылки, упоминания и оглавление с активным заголовком.
- Wiki-ссылки и относительные ссылки обновляются при переименовании и перемещении заметок.

### Интерфейс

- Тёмная, светлая или системная тема; четыре акцента; шрифт чтения и межстрочный интервал.
- Split view: две заметки рядом, вторая панель редактируется независимо.
- Режим фокуса `Ctrl+Shift+F`, ресайз панелей, мобильный drawer файлов.
- Настройки пользователя `Ctrl+,` и отдельные настройки репозитория.

### Команды и доступ

- Организации: создание, переключение пространств, участники и роли.
- Приглашения по одноразовой ссылке; можно отправить письмом, а ожидающее — переотправить
  с новой ссылкой.
- Отделы с ролями руководителя, редактора и читателя.
- Доступ к vault: вся организация или только выбранный отдел и участники.
- Администратор: обзор инсталляции, организации, пользователи, параметры безопасности,
  журнал аудита, SMTP для писем, резервные копии по расписанию и восстановление из интерфейса.
- Пользователя можно создать вручную; в профиле — аватар вместо инициалов.
- Копирование личных заметок и папок в организацию вместе с вложениями.

### Публичная база знаний

- Публикуется не весь репозиторий, а отдельные заметки: у файла в шапке появляется
  `publish: true`. Кнопка «Опубликовать» есть в тулбаре заметки и в панели «Сайт».
- Изменения видны читателям сразу после сохранения: отметка хранится в git вместе с текстом.
- Закрытые заметки не попадают в публичное дерево, поиск и ссылки. Если открытая заметка
  ссылается на закрытую, на сайте остаётся обычный текст без ссылки.
- Администратор базы знаний настраивает название, адрес `/pub/<адрес>`, главную страницу
  и правило для новых заметок: «Закрыты» или «Папка целиком».
- Разделы собираются из папок автоматически: заметки из корня попадают в «Обзор»,
  остальные — в раздел своей верхней папки.
- Ссылки на заметки стабильны, страницы закрыты от индексации поисковиками.
- Читальный формат: крупный текст, оглавление, поиск `Ctrl+K` и навигация по разделам.
  Сайт открывается без входа и регистрации.

![Публичная база знаний](docs/screenshots/public.png)

### Git и эксплуатация

- Коммит на сохранение, push в remote, очередь push с ретраями, распределённые блокировки.
- История коммитов, diff по файлу, восстановление версии новым коммитом.
- Подключение HTTPS-репозиториев по токену, SSH по deploy-ключу и локальных `file://`.
- Установка вручную или через Ansible, HTTPS через Caddy, бэкапы, восстановление и обновление.

## Скриншоты

| Заметка в режиме Live | Поиск `Ctrl+K` |
|---|---|
| ![Заметка в режиме Live](docs/screenshots/note.png) | ![Поиск по репозиторию](docs/screenshots/search.png) |
| **Администрирование** | **Мобильный интерфейс** |
| ![Администрирование организации](docs/screenshots/admin.png) | ![Vault на телефоне](docs/screenshots/mobile.png) |

## Установка

Нужен Linux-сервер с Docker, 2 vCPU, 4 ГБ RAM и доступ к репозиторию исходников. Проверено
на Ubuntu 22.04 и 24.04. Для HTTPS — домен, A-запись которого указывает на сервер.

> Репозиторий `nikolayblazhko/knowledge_vault` сейчас приватный: при клонировании GitHub
> попросит personal access token с правом чтения вместо пароля. Вариант с SSH-ключом —
> [ниже](#клонирование-по-ssh). Если репозиторий станет публичным, доступ не понадобится.

```bash
# 1. Код нужной версии
sudo mkdir -p /opt/vault && sudo chown "$USER":"$USER" /opt/vault
git clone --branch v0.8.0-beta.1 --depth 1 \
  https://github.com/nikolayblazhko/knowledge_vault.git /opt/vault
cd /opt/vault

# 2. Секреты и настройки
./scripts/init.sh        # создаёт .env и генерирует SESSION_SECRET, ENCRYPTION_KEY
nano .env                # APP_PORT и ALLOWED_ORIGINS; для HTTPS — ещё VAULT_SITE_ADDRESS и COOKIE_SECURE

# 3. Запуск
docker compose up -d --build
./scripts/smoke.sh

# 4. Откройте в браузере
# http://IP_СЕРВЕРА:8080
```

Зарегистрируйте аккаунт — первый пользователь становится администратором — и подключите
репозиторий с заметками. Первый запуск занимает 10–30 секунд: миграции, healthchecks,
сертификат Caddy.

### Требования

| Компонент | Минимум | Комментарий |
|---|---|---|
| ОС | Ubuntu 22.04/24.04 | Другой Linux с Docker тоже подойдёт |
| CPU / RAM | 2 vCPU / 4 ГБ | Для небольших vault достаточно |
| Диск | 20 ГБ | Зависит от размера репозитория и вложений |
| Docker | Engine + Compose v2 | Ставится шагом ниже |
| Доступ к исходникам | HTTPS-токен или SSH-ключ | Для клонирования приватного репозитория |
| Для HTTPS | Домен + порты 80/443 | A-запись домена указывает на сервер |

Пользователь должен иметь `sudo`. Все команды выполняются на сервере, если не сказано иное.

### Docker

```bash
sudo apt update
sudo apt install -y ca-certificates curl git openssl
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker "$USER"
newgrp docker
docker compose version
```

Если `newgrp` недоступен — выйдите и зайдите по SSH снова.

### Клонирование по SSH

SSH-ключ нужен, если вы клонируете приватный репозиторий по SSH или если Ansible ставит
Vault на чистый сервер и сам делает первый `git clone`.

```bash
ssh-keygen -t ed25519 -C "vault-source" -f ~/.ssh/vault_source -N ""
cat ~/.ssh/vault_source.pub
```

Добавьте публичную часть в GitHub: **Settings → Deploy keys → Add deploy key** (только чтение),
затем:

```bash
sudo mkdir -p /opt/vault && sudo chown "$USER":"$USER" /opt/vault
GIT_SSH_COMMAND="ssh -i ~/.ssh/vault_source -o IdentitiesOnly=yes" \
  git clone --branch v0.8.0-beta.1 --depth 1 \
  git@github.com:nikolayblazhko/knowledge_vault.git /opt/vault
cd /opt/vault
```

### HTTPS через Caddy

1. A-запись `vault.example.com` → IP сервера.
2. Порты 80 и 443 открыты: `sudo ufw allow 80,443/tcp`.
3. В `.env`: `APP_PORT=80`, `HTTPS_PORT=443`, `VAULT_SITE_ADDRESS=vault.example.com`,
   `COOKIE_SECURE=true`, `ALLOWED_ORIGINS=https://vault.example.com`.
4. Перезапуск и проверка:

```bash
docker compose up -d
docker compose logs -f web      # Caddy выпускает сертификат
curl -I https://vault.example.com
```

Сертификат Let's Encrypt продлевается автоматически и хранится в томах `caddy-data`
и `caddy-config`. Порт 80 должен быть доступен из интернета — это условие выпуска сертификата.

### Файрвол

```bash
# HTTP-режим
sudo ufw allow OpenSSH && sudo ufw allow 8080/tcp && sudo ufw enable

# HTTPS-режим
sudo ufw allow OpenSSH && sudo ufw allow 80,443/tcp && sudo ufw enable
```

Не оставляйте бету открытой в интернет без HTTPS: регистрация пока открыта.

### Бэкапы

```bash
./scripts/backup.sh /var/backups/vault     # дамп Postgres + /data + .env, хранится 14 дней
```

Cron:

```cron
0 3 * * * cd /opt/vault && ./scripts/backup.sh /var/backups/vault >> /var/log/vault-backup.log 2>&1
```

API должен быть запущен: скрипт делает `pg_dump` и архивирует данные через контейнер.
Администратор может создавать и скачивать архивы в **Администрирование системы → Резервные
копии**; архивы интерфейса и `scripts/backup.sh` не взаимозаменяемы, а архив интерфейса
не содержит `.env` — для полного переноса используйте CLI-бэкап.

### Обновление

```bash
# установлен тег беты
cd /opt/vault
./scripts/backup.sh /var/backups/vault
git fetch --tags --depth 1
git checkout v0.8.0-beta.1
sed -i 's/^APP_VERSION=.*/APP_VERSION=0.8.0-beta.1/' .env
sed -i "s/^GIT_SHA=.*/GIT_SHA=$(git rev-parse --short HEAD)/" .env
docker compose up -d --build && ./scripts/smoke.sh
```

Если работаете с веткой `main` — `./scripts/update.sh`: бэкап, `git pull --ff-only`,
пересборка, ожидание health и подсказка отката при ошибке. Миграции применяются при старте API.

### Восстановление

```bash
./scripts/restore.sh /var/backups/vault/vault-2026-12-02T03-00-00.tar.gz
./scripts/restore.sh /var/backups/vault/vault-2026-12-02T03-00-00.tar.gz --yes  # без подтверждения
```

Скрипт проверяет контрольную сумму, останавливает API и web, пересоздаёт базу, распаковывает
репозитории, поднимает стек и ждёт health. Восстановление заменяет текущие данные — проверьте
его на тестовом стенде.

### Ansible

```bash
sudo apt install -y python3-venv          # Ubuntu 22.04: python3.10-venv
python3 -m venv .venv && . .venv/bin/activate
pip install ansible-core
cp ansible/inventory.example.ini ansible/inventory.ini
nano ansible/inventory.ini
ansible-playbook -i ansible/inventory.ini ansible/playbook.yml --ask-become-pass
```

Плейбук ставит Docker, копирует deploy-ключ, клонирует репозиторий, генерирует `.env`,
собирает стек, ждёт `/api/health` и настраивает ufw. Повторный запуск идемпотентен.
Переменные и HTTPS-режим — в [ansible/README.md](ansible/README.md).

### Диагностика

```bash
docker compose ps
docker compose logs -f api --tail=100
./scripts/smoke.sh
```

| Симптом | Что проверить |
|---|---|
| `port is already allocated` | занят `APP_PORT` или `HTTPS_PORT`; поменяйте в `.env` |
| 403 при сохранении/входе | `ALLOWED_ORIGINS` не совпадает с адресом в браузере |
| Не подключается репозиторий | доступ к git с сервера, deploy key, `ssh -T git@github.com` |
| Caddy не получает сертификат | DNS ещё не обновился, порт 80 закрыт, домен не совпадает |
| API перезапускается | `docker compose logs api`; чаще всего `DATABASE_URL` или миграции |
| Пустой интерфейс после обновления | `docker compose up -d --build web`; сверьте `GIT_SHA` в `/api/version` |
| Страница висит, а `curl` работает | очистите HTTP/3-кэш браузера или откройте приватное окно |

### Переменные окружения

`./scripts/init.sh` заполняет обязательные значения. Остальные можно менять в `.env`
и перезапускать `docker compose up -d`.

| Переменная | По умолчанию | Назначение |
|---|---|---|
| `PORT` | `3000` | порт API внутри контейнера |
| `DATABASE_URL` | `postgres://vault:vault@db:5432/vault` | Postgres |
| `DATA_DIR` | `/data` в Docker | репозитории и служебные файлы |
| `SESSION_SECRET` | — | подпись cookie, обязателен в production |
| `ENCRYPTION_KEY` | — | AES-256-GCM для токенов и SSH-ключей |
| `COOKIE_SECURE` | `false` | `true` при HTTPS |
| `ALLOWED_ORIGINS` | пусто | разрешённые Origin через запятую |
| `APP_PORT` | `8080` | внешний порт web-контейнера |
| `HTTPS_PORT` | `443` | внешний порт HTTPS |
| `VAULT_SITE_ADDRESS` | `:80` | адрес Caddy: `:80` или домен |
| `SSH_STRICT_HOST_KEY_CHECKING` | `accept-new` | `yes` — отвергать неизвестный host key |
| `VAULT_LOCK_TIMEOUT_MS` | `15000` | ожидание блокировки vault, затем `423` |
| `GIT_PUSH_TIMEOUT_MS` | `60000` | таймаут фонового `git push`; не блокирует сохранение |
| `RUN_JOBS` | `true` | `false` — не запускать очередь push в этом процессе |
| `BACKUP_RETENTION_DAYS` | `14` | срок хранения бэкапов |
| `BACKUP_MAX_UPLOAD_MB` | `4096` | максимальный размер архива при восстановлении |

### После установки

1. Проверьте `./scripts/smoke.sh` и вход в интерфейс.
2. Подключите репозиторий с заметками и сохраните тестовую заметку.
3. Настройте cron для бэкапов.
4. Восстановите бэкап на тестовом стенде — не только создайте архив.
5. Если сервер доступен из интернета, включите HTTPS до регистрации реальных пользователей.
6. При необходимости задайте SMTP в **Администрирование системы → Почта** и отправьте письмо.

Удаление: `docker compose down -v` (вместе с томами Postgres и репозиториев — необратимо),
затем `rm -rf /opt/vault`.

## Подключение репозитория заметок

| Что вставляем | Как понимается |
|---|---|
| `https://github.com/you/notes.git` | HTTPS-репозиторий |
| `you/notes` | сокращение для `https://github.com/you/notes.git` |
| `https://git.example.com/team/kb` | GitLab, Gitea, Forgejo, любой git по HTTPS |
| `git@github.com:you/notes.git` | SSH (scp-синтаксис) |
| `ssh://git@host:2222/team/kb.git` | SSH с явным портом |
| `file:///srv/repos/kb.git` | локальный репозиторий на сервере |

Приватный HTTPS-репозиторий подключается с personal access token; токен хранится в базе
в зашифрованном виде (AES-256-GCM) и не попадает в URL или `.git/config`. Для SSH приложение
создаёт отдельный ed25519 deploy-ключ на vault и показывает публичную часть для добавления
в GitHub/GitLab/Gitea.

## Документация

| Документ | О чём |
|---|---|
| [BETA-RELEASE.md](BETA-RELEASE.md) | состав беты, приёмка, ограничения, публикация GitHub Release |
| [RELEASE-NOTES-v0.8.0-beta.1.md](RELEASE-NOTES-v0.8.0-beta.1.md) | текст для страницы релиза |
| [CHANGELOG.md](CHANGELOG.md) | изменения по версиям |
| [ROADMAP.md](ROADMAP.md) | что дальше: приглашения в отдел и vault, M2.5, M3 |
| [CONCEPT.md](CONCEPT.md) | архитектура и принятые решения |
| [ansible/README.md](ansible/README.md) | установка через Ansible |
| [tests/visual/README.md](tests/visual/README.md) | визуальные и функциональные Playwright-тесты |
| [LICENSE](LICENSE), [NOTICE](NOTICE) | лицензия Apache-2.0 и авторство |

## Локальная разработка

Нужны Node.js 20.11+, PostgreSQL 16+ и git.

```bash
npm install
npm run dev:api     # API на http://localhost:3000
npm run dev:web     # интерфейс на http://localhost:5173, /api проксируется на API
npm run typecheck
npm run build
```

В development-режиме секреты подставляются безопасными значениями по умолчанию; для
production они обязательны и генерируются `scripts/init.sh`. Переменные окружения описаны
в разделе [«Переменные окружения»](#переменные-окружения).

### Тесты

```bash
npm -w @vault/api test        # API-тесты, нужен PostgreSQL (TEST_DATABASE_URL)

docker compose up -d --build  # стек для e2e
npm run seed                  # детерминированные аккаунт, пространство, vault и заметки
scripts/smoke.sh
VAULT_BASE_URL=http://127.0.0.1:8080 \
VAULT_TEST_EMAIL=e2e@vault.local \
VAULT_TEST_PASSWORD=secret123 \
npm run test:visual -- --grep-invert @pixel
```

API-тесты пересоздают схему в тестовой базе. `npm run seed` идемпотентен, но после
`docker compose down -v` его нужно запустить снова. Пиксельные проверки (`@pixel`) обновляются
локально через `npm run test:visual:update`; в CI они не запускаются из-за различий шрифтов
и версий Chrome. Подробности — в [tests/visual/README.md](tests/visual/README.md).

CI (`.github/workflows/ci.yml`) собирает проект, прогоняет API-тесты на Postgres и поднимает
Docker Compose для seed, smoke и функциональных Playwright-сценариев.

## Безопасность

- Пароли — scrypt, сессии — случайный токен в httpOnly/SameSite cookie, в базе только SHA-256.
- State-changing запросы проверяют `Origin`; API принимает только JSON.
- Токены и приватные SSH-ключи шифруются AES-256-GCM; ключ существует только как файл 0600
  на время git-операции.
- Пути нормализуются, выход за пределы vault и доступ к `.git` запрещены.
- Git вызывается через `execFile`, без shell-интерполяции.

## Ограничения беты

- Приглашения пока только в организацию; приглашений в отдел или конкретный vault нет.
- Руководитель отдела управляет составом через API, отдельного экрана для него нет.
- Администратор управляет организациями и пользователями, но не получает
  автоматический доступ к заметкам.
- Регистрация открыта по умолчанию; домены можно ограничить в администрировании.
  Не выставляйте бету в интернет без HTTPS и дополнительной защиты.
- Нет сброса пароля, смены email и удаления аккаунта из интерфейса.
- Нет тегов, свойств, шаблонов, daily notes и графа связей — это M2.5.
- Черновики хранятся в `localStorage` браузера и не синхронизируются между устройствами.
- LFS не включён; лимит вложения — 25 МБ, аватара — 2 МБ.
- Обработчик очереди push работает внутри процесса API, отдельного воркера нет.
- Несколько API на разных хостах требуют общего хранилища репозиториев.

## Лицензия

Vault распространяется под [Apache License 2.0](LICENSE).
Copyright 2026 Nikolay Blazhko; сведения об авторстве — в [NOTICE](NOTICE).

Вы можете использовать, изменять и распространять проект, в том числе в коммерческих целях,
при сохранении уведомлений об авторстве и условий лицензии. Проект поставляется «как есть»,
без гарантий.
