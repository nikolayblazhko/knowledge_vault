# Установка Vault с нуля

**Версия:** `v0.7.0-beta.1`
**Проверено на:** Ubuntu 22.04 / 24.04, Docker Compose v2.

Два способа: вручную по шагам (вариант A) или через Ansible (вариант B). Оба ставят один и тот
же стек и используют одни скрипты обслуживания. Состав беты и известные ограничения —
в [BETA-RELEASE.md](BETA-RELEASE.md).

> **Доступ к исходникам.** Репозиторий `nikolayblazhko/knowledge_vault` сейчас приватный.
> Для установки нужен HTTPS-токен с доступом на чтение или SSH-ключ. Если репозиторий станет
> публичным, токен и ключ не понадобятся.

## Короткая версия

```bash
# Ubuntu, Docker и доступ к репозиторию уже есть
sudo mkdir -p /opt/vault && sudo chown "$USER":"$USER" /opt/vault
git clone --branch v0.7.0-beta.1 --depth 1 \
  https://github.com/nikolayblazhko/knowledge_vault.git /opt/vault
# приватный репозиторий: username + personal access token с правом repo read
cd /opt/vault
./scripts/init.sh
nano .env                    # APP_PORT и ALLOWED_ORIGINS
docker compose up -d --build
# первый запуск: дождитесь healthy у api/web, затем
./scripts/smoke.sh
```

Откройте `http://IP_СЕРВЕРА:8080`, зарегистрируйтесь и подключите репозиторий с заметками.
Ниже — то же самое с объяснениями, HTTPS, бэкапами и восстановлением.

---

## 1. Что нужно

| Компонент | Минимум | Комментарий |
|---|---|---|
| ОС | Ubuntu 22.04/24.04 | Другой Linux с Docker тоже подойдёт |
| CPU / RAM | 2 vCPU / 4 ГБ | Для небольших vault достаточно |
| Диск | 20 ГБ | Зависит от размера репозитория и вложений |
| Docker | Engine + Compose v2 | Ставится на шаге 2 |
| Python 3 + venv | 3.10+ | Только для Ansible: `python3-venv` / `python3.10-venv` |
| Доступ к исходникам | HTTPS-токен или SSH-ключ | Для первого клонирования приватного репозитория |
| Для HTTPS | Домен + порты 80/443 | A-запись домена указывает на сервер |

Пользователь должен иметь `sudo` и доступ по SSH. Все команды ниже выполняются на сервере,
если не сказано иное.

## 2. Docker

```bash
sudo apt update
sudo apt install -y ca-certificates curl git openssl
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker "$USER"
newgrp docker
docker run --rm hello-world
```

Если `newgrp` недоступен — выйдите и зайдите по SSH снова, чтобы группа `docker` применилась.
Проверка: `docker compose version`.

## 3. Код нужной версии

### Вариант 1: HTTPS (проще)

Для приватного репозитория GitHub попросит username и **personal access token** вместо пароля.
Токену достаточно scope `repo` (read). Токен не сохраняйте в URL и не коммитьте.

```bash
sudo mkdir -p /opt/vault
sudo chown "$USER":"$USER" /opt/vault

git clone --branch v0.7.0-beta.1 --depth 1 \
  https://github.com/nikolayblazhko/knowledge_vault.git /opt/vault

cd /opt/vault
git describe --tags --always
```

Если репозиторий станет публичным, токен не понадобится. Для `git pull` в будущем
настройте credential helper или используйте SSH-вариант ниже.

### Вариант 2: SSH-ключ

SSH-ключ нужен, если вы клонируете приватный репозиторий по SSH или если Ansible ставит
Vault на **чистый** сервер и сам делает первый `git clone`. Если `/opt/vault` уже содержит
клон, этот ключ для Ansible не требуется.

```bash
ssh-keygen -t ed25519 -C "vault-source" -f ~/.ssh/vault_source -N ""
cat ~/.ssh/vault_source.pub
```

Добавьте публичную часть в GitHub: **Settings → Deploy keys → Add deploy key**, доступ
только на чтение. Затем:

```bash
sudo mkdir -p /opt/vault
sudo chown "$USER":"$USER" /opt/vault

GIT_SSH_COMMAND="ssh -i ~/.ssh/vault_source -o IdentitiesOnly=yes" \
  git clone --branch v0.7.0-beta.1 --depth 1 \
  git@github.com:nikolayblazhko/knowledge_vault.git /opt/vault

cd /opt/vault
git describe --tags --always
```

Чтобы `git fetch/pull` работал без длинных переменных, добавьте в `~/.ssh/config`:

```sshconfig
Host github.com
  IdentityFile ~/.ssh/vault_source
  IdentitiesOnly yes
  StrictHostKeyChecking accept-new
```

> Это ключ **к исходникам Vault**, а не к репозиторию заметок. Для заметок приложение
> создаёт отдельный deploy-ключ само и показывает его в настройках vault.

## 4. Конфигурация `.env`

```bash
./scripts/init.sh
nano .env
```

`init.sh` создаёт `.env` со случайными `POSTGRES_PASSWORD`, `SESSION_SECRET` и
`ENCRYPTION_KEY`, ставит права `600` и больше ничего не перезаписывает. Минимальный локальный
вариант:

```dotenv
APP_PORT=8080
HTTPS_PORT=443
VAULT_SITE_ADDRESS=:80
COOKIE_SECURE=false
ALLOWED_ORIGINS=http://192.168.1.10:8080
```

`ALLOWED_ORIGINS` должен **точно** совпадать с адресом в браузере: схема, хост и порт.
Если открываете по `http://vault.local:8080`, укажите именно его. Несколько адресов — через
запятую, без пробелов.

Для домена и HTTPS:

```dotenv
APP_PORT=80
HTTPS_PORT=443
VAULT_SITE_ADDRESS=vault.example.com
COOKIE_SECURE=true
ALLOWED_ORIGINS=https://vault.example.com
```

`COOKIE_SECURE=true` только когда приложение реально открывается по HTTPS, иначе вход
перестанет работать.

## 5. Запуск

```bash
docker compose up -d --build
docker compose ps
curl -fsS http://127.0.0.1:8080/api/health
./scripts/smoke.sh
```

Первый запуск может занять 10–30 секунд: Postgres применяет миграции, API и web проходят
healthcheck, Caddy выпускает сертификат. Если страница открылась, но ещё «крутится» —
подождите и проверьте `docker compose ps`; не перезапускайте стек сразу.

`smoke.sh` проверяет health, `/api/version` и отдачу интерфейса. Ожидаемо: версия
`0.7.0-beta.1` и `Smoke OK`.

Откройте адрес из `ALLOWED_ORIGINS`, зарегистрируйте аккаунт. Каждый пользователь получает
**личное пространство**; это не глобальный администратор сервера. Затем подключите репозиторий
с заметками:

- HTTPS-ссылку и personal access token для приватного репозитория;
- SSH-ссылку и deploy-ключ, который покажет приложение;
- `file:///srv/repos/kb.git`, если репозиторий уже лежит на сервере.

## 6. HTTPS через Caddy

1. A-запись `vault.example.com` → IP сервера.
2. Порты 80 и 443 открыты (см. шаг 7).
3. В `.env` выставлены `APP_PORT=80`, `HTTPS_PORT=443`, `VAULT_SITE_ADDRESS=vault.example.com`,
   `COOKIE_SECURE=true`, `ALLOWED_ORIGINS=https://vault.example.com`.
4. Открой порты до запуска Caddy (если ещё не открыты):

```bash
sudo ufw allow 80,443/tcp
```

5. Перезапуск:

```bash
docker compose up -d
docker compose logs -f web
```

Caddy сам получит сертификат Let's Encrypt и будет продлевать его. Сертификаты лежат в томах
`caddy-data` и `caddy-config` и переживают пересборку. Проверка:

```bash
curl -I https://vault.example.com
```

Порт 80 должен быть доступен из интернета — это условие выпуска сертификата. Если 80 занят
другим сервисом, освободите его; DNS-валидация в этой бете не настроена.

## 7. Файрвол

Локальный HTTP-режим:

```bash
sudo ufw allow OpenSSH
sudo ufw allow 8080/tcp
sudo ufw enable
sudo ufw status
```

HTTPS-режим:

```bash
sudo ufw allow OpenSSH
sudo ufw allow 80,443/tcp
sudo ufw enable
```

Порт `APP_PORT` в HTTPS-режиме — это 80, отдельно открывать 8080 не нужно. Не оставляйте
бету открытой в интернет без HTTPS: регистрация пока открыта.

## 8. Бэкапы

```bash
./scripts/backup.sh /var/backups/vault
ls -lh /var/backups/vault
```

В архив входят дамп Postgres, каталог `/data` (репозитории, SSH-ключи, `known_hosts`) и `.env`.
Архив и `.sha256` создаются с правами `600`; хранятся 14 дней, срок меняется
`BACKUP_RETENTION_DAYS`.

Cron:

```bash
crontab -e
```

```cron
0 3 * * * cd /opt/vault && ./scripts/backup.sh /var/backups/vault >> /var/log/vault-backup.log 2>&1
```

API должен быть запущен: скрипт делает `pg_dump` и архивирует данные через контейнер.

### Бэкапы из интерфейса

Системный администратор может создать и скачать резервную копию в
**Администрирование системы → Резервные копии**. В архив входят дамп Postgres и каталог
репозиториев `/data/repos`; служебные каталоги `tmp` и `backups`, а также `.env` не входят.
Архивы хранятся в томе API (`/data/backups`) и переживают пересоздание контейнеров, но не
заменяют внешний бэкап: скачивайте архив на другой сервер.

Восстановление загружает архив того же формата, проверяет состав и контрольные суммы, создаёт
страховочную копию `pre-restore`, заменяет базу и репозитории и перезапускает API. На время
восстановления изменяющие запросы получают `503`, поэтому не запускайте его во время активной
работы. Восстановление выполняет только системный администратор и требует ввести
`ВОССТАНОВИТЬ`. Размер загружаемого архива ограничен `BACKUP_MAX_UPLOAD_MB` (по умолчанию
4096 МБ).

Архивы интерфейса и `scripts/backup.sh` не взаимозаменяемы: CLI-скрипт восстанавливает только
свои архивы, а раздел в интерфейсе — только архивы, созданные в нём.

Архив интерфейса не содержит `.env`. При восстановлении на другом сервере сохраните прежние
`SESSION_SECRET` и `ENCRYPTION_KEY`: без прежнего `ENCRYPTION_KEY` зашифрованные SSH-ключи и
пароль SMTP из дампа не расшифруются. Для полного переноса используйте CLI-бэкап, который
включает `.env`.

## 9. Обновление

### Если установлен тег беты

```bash
cd /opt/vault
./scripts/backup.sh /var/backups/vault
git fetch --tags --depth 1
git checkout v0.7.0-beta.1
sed -i 's/^APP_VERSION=.*/APP_VERSION=0.7.0-beta.1/' .env
sed -i "s/^GIT_SHA=.*/GIT_SHA=$(git rev-parse --short HEAD)/" .env
docker compose up -d --build
./scripts/smoke.sh
```

Миграции применяются автоматически при старте API. Для перехода на следующий тег замените
версию в `git checkout`.

### Если работаете с веткой `main`

```bash
cd /opt/vault
./scripts/update.sh
```

Скрипт делает бэкап, `git pull --ff-only`, обновляет `APP_VERSION` и `GIT_SHA`, пересобирает
стек и ждёт health. Если health не поднялся — остановится и подскажет команду отката.

## 10. Восстановление

```bash
./scripts/restore.sh /var/backups/vault/vault-2026-12-02T03-00-00.tar.gz
# без интерактивного подтверждения:
./scripts/restore.sh /var/backups/vault/vault-2026-12-02T03-00-00.tar.gz --yes
```

Скрипт проверяет контрольную сумму, останавливает API и web, пересоздаёт базу, распаковывает
репозитории, поднимает стек и ждёт health. `.env` из архива используется, только если
локального нет. Восстановление заменяет текущие данные — проверяйте его на тестовом стенде.

## 11. Ansible

На машине, откуда ставите:

```bash
sudo apt install -y python3-venv
# Ubuntu 22.04: sudo apt install -y python3.10-venv

python3 -m venv .venv
. .venv/bin/activate
pip install ansible-core
cp ansible/inventory.example.ini ansible/inventory.ini
nano ansible/inventory.ini
```

```ini
[vault]
192.168.1.10 ansible_user=ubuntu ansible_ssh_private_key_file=~/.ssh/id_ed25519

[vault:vars]
vault_repo_key=~/.ssh/vault_source
vault_branch=v0.7.0-beta.1
app_port=8080
vault_site_address=":80"
allowed_origins=http://192.168.1.10:8080
```

Запуск:

```bash
ansible-playbook -i ansible/inventory.ini ansible/playbook.yml --ask-become-pass
```

Плейбук ставит Docker, при необходимости копирует deploy-ключ и клонирует репозиторий,
генерирует `.env`, собирает стек, ждёт `/api/health` и настраивает ufw. Если `/opt/vault`
уже содержит `.git`, клон и ключ пропускаются. Повторный запуск идемпотентен: существующие
`.env` и клон не перезаписываются.

Для HTTPS добавьте `vault_site_address=vault.example.com`, `app_port=80`,
`cookie_secure=true` и `allowed_origins=https://vault.example.com`, затем запустите плейбук
ещё раз. Подробности — в [ansible/README.md](ansible/README.md).

## 12. Диагностика

```bash
docker compose ps
docker compose logs -f api --tail=100
docker compose logs -f web --tail=50
./scripts/smoke.sh
```

| Симптом | Что проверить |
|---|---|
| `port is already allocated` | занят `APP_PORT` или `HTTPS_PORT`; поменяйте в `.env` |
| 403 при сохранении/входе | `ALLOWED_ORIGINS` не совпадает с адресом в браузере |
| Не подключается репозиторий | доступ к git с сервера, deploy key, `ssh -T git@github.com` |
| Caddy не получает сертификат | DNS ещё не обновился, порт 80 закрыт, домен не совпадает |
| API перезапускается | `docker compose logs api`; чаще всего `DATABASE_URL` или миграции |
| Пустой интерфейс после обновления | `docker compose up -d --build web`; проверьте `GIT_SHA` в `/api/version` |
| Долго не открывается после старта | подождите 10–30 с; `docker compose ps`, `docker compose logs web` |
| Страница висит, а `curl` работает | очистите HTTP/3-кэш браузера или откройте приватное окно; в текущей версии h3 отключён |

## 13. Удаление

```bash
cd /opt/vault
docker compose down -v
cd /
rm -rf /opt/vault
```

`docker compose down -v` удаляет тома с Postgres и репозиториями. Это необратимо: сначала
сделайте бэкап и убедитесь, что он восстановим.

## 14. Переменные окружения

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

## 15. После установки

1. Проверьте `./scripts/smoke.sh` и вход в интерфейс.
2. Подключите репозиторий с заметками и сохраните тестовую заметку.
3. Настройте cron для бэкапов.
4. Восстановите бэкап на тестовом стенде — не только создайте архив.
5. Если сервер доступен из интернета, включите HTTPS до регистрации реальных пользователей.
6. При необходимости задайте SMTP в **Администрирование системы → Почта** и отправьте тестовое
   письмо. Пароль хранится в базе зашифрованным и не возвращается в интерфейс.

Первый зарегистрированный пользователь становится системным администратором. Регистрация
в бете открыта, поэтому включайте HTTPS до появления реальных пользователей.
