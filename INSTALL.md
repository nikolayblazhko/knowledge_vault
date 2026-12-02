# Установка Vault

Версия: `v0.5.0-beta.1`.

Два способа: вручную по шагам (вариант A) или через Ansible (вариант B). Оба ставят один и тот же
стек и используют одни скрипты обслуживания. Чек-лист приёмки и известные ограничения —
в [BETA-RELEASE.md](BETA-RELEASE.md).

- **A. Вручную** — универсальный, подходит для одного домашнего сервера, всё видно по шагам.
- **B. Ansible** — воспроизводимо, удобно для нескольких серверов и повторной установки.

## Что нужно

- Ubuntu 22.04 или 24.04, 2 vCPU, 4 ГБ RAM, 20 ГБ диска.
- Пользователь с `sudo` и доступом по SSH-ключу.
- Docker и Docker Compose plugin (ставится на шаге 1 или плейбуком).
- Deploy key от GitHub с доступом на чтение (репозиторий приватный).
- Для HTTPS: домен, A-запись которого указывает на сервер, и открытые порты 80/443.

Данные хранятся в двух Docker-томах: `vault_pgdata` (Postgres) и `vault_vault-data`
(репозитории, SSH-ключи, known_hosts). `.env` содержит секреты и входит в бэкап.

---

## Вариант A. Вручную

### 1. Docker

```bash
sudo apt update
sudo apt install -y ca-certificates curl git
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker "$USER"
newgrp docker
docker run --rm hello-world
```

Если `newgrp` недоступен — выйдите и зайдите по SSH снова, чтобы группа `docker` применилась.

### 2. Код

```bash
ssh-keygen -t ed25519 -C "vault-server" -f ~/.ssh/vault_deploy -N ""
cat ~/.ssh/vault_deploy.pub
```

Добавьте ключ в GitHub: **Settings → Deploy keys → Add deploy key**, доступ только на чтение.

```bash
sudo mkdir -p /opt/vault
sudo chown "$USER":"$USER" /opt/vault
GIT_SSH_COMMAND="ssh -i ~/.ssh/vault_deploy" \
  git clone git@github.com:nikolayblazhko/knowledge_vault.git /opt/vault
cd /opt/vault
```

Чтобы `git pull` работал без переменных, добавьте в `~/.ssh/config`:

```sshconfig
Host github.com
  IdentityFile ~/.ssh/vault_deploy
  IdentitiesOnly yes
  StrictHostKeyChecking accept-new
```

### 3. Конфигурация

```bash
./scripts/init.sh
nano .env
```

Минимальный локальный вариант:

```dotenv
APP_PORT=8080
HTTPS_PORT=443
VAULT_SITE_ADDRESS=:80
COOKIE_SECURE=false
ALLOWED_ORIGINS=http://192.168.1.10:8080
```

Адрес в `ALLOWED_ORIGINS` — тот, по которому вы открываете приложение (IP или домен с портом).

### 4. Запуск

```bash
docker compose up -d --build
docker compose ps
curl -fsS http://127.0.0.1:8080/api/health
```

Откройте `http://IP:8080`, зарегистрируйте первый аккаунт (он становится владельцем) и
подключите репозиторий по HTTPS или SSH.

### 5. Файрвол

```bash
sudo ufw allow OpenSSH
sudo ufw allow 8080/tcp
sudo ufw enable
sudo ufw status
```

Для домена с HTTPS:

```bash
sudo ufw allow 80,443/tcp
```

### 6. HTTPS

1. A-запись `vault.example.com` → IP сервера.
2. В `.env`:

```dotenv
APP_PORT=80
HTTPS_PORT=443
VAULT_SITE_ADDRESS=vault.example.com
COOKIE_SECURE=true
ALLOWED_ORIGINS=https://vault.example.com
```

3. Перезапуск:

```bash
docker compose up -d
docker compose logs -f web
```

Caddy сам получит сертификат Let's Encrypt. Проверка:

```bash
curl -I https://vault.example.com
```

Порт 80 должен быть доступен из интернета — это условие выпуска сертификата. Если 80 занят
другим сервисом, остановите его или используйте DNS-валидацию (в бете не настроена).

### 7. Бэкап

```bash
./scripts/backup.sh /var/backups/vault
ls -lh /var/backups/vault
```

В архив входят дамп базы, репозитории, `.env` и контрольная сумма. Хранится 14 дней
(`BACKUP_RETENTION_DAYS` меняет срок).

Cron:

```bash
crontab -e
```

```cron
0 3 * * * cd /opt/vault && ./scripts/backup.sh /var/backups/vault >> /var/log/vault-backup.log 2>&1
```

### 8. Обновление

```bash
cd /opt/vault
./scripts/update.sh
```

Скрипт делает бэкап, `git pull --ff-only`, пересборку, ждёт health и печатает версию.
Если health не поднялся — остановится и подскажет, как откатиться.

### 9. Восстановление

```bash
./scripts/restore.sh /var/backups/vault/vault-2026-01-15T03-00-00.tar.gz
# или без интерактивного подтверждения:
./scripts/restore.sh /var/backups/vault/vault-...tar.gz --yes
```

Скрипт проверяет сумму, останавливает API и web, пересоздаёт базу, распаковывает репозитории,
поднимает стек и ждёт health. `.env` из архива используется, только если локального нет.

### 10. Диагностика

```bash
docker compose ps
docker compose logs -f api --tail=100
docker compose logs -f web --tail=50
./scripts/smoke.sh
```

Частые проблемы:

| Симптом | Причина |
|---|---|
| `port is already allocated` | занят `APP_PORT`/`HTTPS_PORT` — поменяйте в `.env` |
| 403 на сохранение | `ALLOWED_ORIGINS` не совпадает с адресом в браузере |
| Не подключается репозиторий | нет доступа к GitHub с сервера, проверьте deploy key и `ssh -T git@github.com` |
| Caddy не получает сертификат | DNS ещё не обновился или порт 80 закрыт |
| API перезапускается | `docker compose logs api`, чаще всего неверный `DATABASE_URL` или миграции |

---

## Вариант B. Ansible

### 1. Подготовка

На машине, откуда ставите:

```bash
python3 -m venv .venv
. .venv/bin/activate
pip install ansible-core
```

Нужен SSH-доступ на сервер и deploy key от репозитория.

### 2. Inventory

```bash
cp ansible/inventory.example.ini ansible/inventory.ini
nano ansible/inventory.ini
```

```ini
[vault]
192.168.1.10 ansible_user=ubuntu ansible_ssh_private_key_file=~/.ssh/id_ed25519

[vault:vars]
vault_repo_key=~/.ssh/vault_deploy
app_port=8080
vault_site_address=":80"
allowed_origins=http://192.168.1.10:8080
```

### 3. Запуск

```bash
ansible-playbook -i ansible/inventory.ini ansible/playbook.yml --ask-become-pass
```

Плейбук:

1. ставит Docker и базовые пакеты;
2. копирует deploy key и настраивает `~/.ssh/config`;
3. клонирует репозиторий в `/opt/vault`;
4. генерирует `.env` со случайными секретами (если файла ещё нет);
5. собирает и запускает стек;
6. ждёт `/api/health`;
7. настраивает ufw.

Повторный запуск безопасен: существующие `.env` и клон не перезаписываются.

### 4. HTTPS

```ini
[vault:vars]
vault_site_address=vault.example.com
app_port=80
cookie_secure=true
allowed_origins=https://vault.example.com
```

Запустите плейбук ещё раз. Caddy выпустит сертификат, если DNS уже указывает на сервер.

---

## После установки

1. Откройте адрес, зарегистрируйте аккаунт.
2. Подключите репозиторий: HTTPS с токеном или SSH с deploy-ключом.
3. Настройте cron для бэкапов.
4. Проверьте восстановление на тестовом архиве (не только наличие бэкапа).

Регистрация в бете открыта. Закрытие регистрации и управление пользователями появятся
в админ-панели (M3).

## Обновление и откат

```bash
cd /opt/vault
./scripts/update.sh
```

Откат:

```bash
docker compose down
./scripts/restore.sh /var/backups/vault/<последний архив> --yes
git checkout <предыдущий тег>
./scripts/update.sh
```

## Удаление

```bash
cd /opt/vault
docker compose down
docker volume rm vault_pgdata vault_vault-data
rm -rf /opt/vault
```

Это удаляет все заметки и историю безвозвратно. Перед удалением сделайте бэкап.

## Безопасность

- Не открывайте бета-версию в интернет без HTTPS.
- `.env` и бэкапы содержат секреты — держите их с правами `600`.
- Регулярно обновляйтесь: `./scripts/update.sh`.
- Деплой-ключ даёт доступ только к одному репозиторию; отзывайте его при компрометации.
