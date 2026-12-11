# Установка через Ansible

Вариант для нескольких серверов или воспроизводимой установки. Те же шаги вручную —
в [README.md, раздел «Установка»](../README.md#установка).

## Что нужно

- Ansible на машине, откуда ставите: `ansible-core`.
- SSH-доступ на сервер с `sudo` (можно с `--ask-become-pass`).
- Доступ к репозиторию исходников. Сейчас он приватный. Для **первого** клонирования нужен
  deploy key с правом чтения; если `/opt/vault` уже содержит клон, ключ не требуется.
  Для публичного HTTPS-репозитория ключ тоже не нужен.
- Для HTTPS — домен, указывающий на сервер, и открытые порты 80/443.

```bash
sudo apt install -y python3-venv
# Ubuntu 22.04: sudo apt install -y python3.10-venv

python3 -m venv .venv
. .venv/bin/activate
pip install ansible-core
```

## Inventory

```bash
cp ansible/inventory.example.ini ansible/inventory.ini
nano ansible/inventory.ini
```

```ini
[vault]
192.168.1.10 ansible_user=ubuntu ansible_ssh_private_key_file=~/.ssh/id_ed25519

[vault:vars]
vault_repo_key=~/.ssh/vault_source
vault_branch=v0.8.0-beta.1
app_port=8080
vault_site_address=":80"
allowed_origins=http://192.168.1.10:8080
```

- `vault_repo_key` — локальный путь к приватному ключу на машине, откуда запускается Ansible.
  Нужен только для первого клонирования приватного репозитория; ключ копируется на сервер
  и используется для `git clone/pull`.
- `vault_branch` — тег релиза или `main` для rolling-обновлений.
- `allowed_origins` — точный адрес, по которому открывается интерфейс.

## Если репозиторий уже склонирован

Плейбук можно запускать из существующего `/opt/vault`: он увидит `.git`, пропустит клон
и не потребует `vault_repo_key`. Это удобно при повторной установке или обновлении.

## Запуск

```bash
ansible-playbook -i ansible/inventory.ini ansible/playbook.yml --ask-become-pass
```

Плейбук:

1. ставит Docker, git и базовые пакеты;
2. копирует deploy key и настраивает `~/.ssh/config`;
3. клонирует репозиторий в `/opt/vault`;
4. генерирует `.env` со случайными секретами, если файла ещё нет;
5. собирает и запускает стек;
6. ждёт `/api/health`;
7. настраивает ufw.

Повторный запуск идемпотентен: существующие `.env` и клон не перезаписываются, выполняется
`docker compose up -d --build`.

## HTTPS

```ini
[vault:vars]
vault_site_address=vault.example.com
app_port=80
cookie_secure=true
allowed_origins=https://vault.example.com
```

Запустите плейбук ещё раз. Он обновит управляемые значения в существующем `.env`, откроет
80/443 в ufw до запуска Caddy и перезапустит стек. Caddy получит сертификат Let's Encrypt,
если DNS уже указывает на сервер, а порт 80 доступен из интернета.

Проверка:

```bash
curl -I https://vault.example.com
curl -fsS https://vault.example.com/api/health
docker compose logs -f web
```

Сертификаты Caddy хранятся в томах `caddy-data` и `caddy-config`, поэтому переживают
пересборку и обновление контейнера.

## Проверка

```bash
curl -fsS http://127.0.0.1:8080/api/health
curl -fsS http://127.0.0.1:8080/api/version
```

Или на сервере:

```bash
cd /opt/vault
./scripts/smoke.sh
```

## Обновление

Для rolling-обновлений с `main`:

```bash
cd /opt/vault
./scripts/update.sh
```

Для перехода на новый тег:

```bash
cd /opt/vault
./scripts/backup.sh /var/backups/vault
git fetch --tags --depth 1
git checkout v0.8.0-beta.1
docker compose up -d --build
```

Перед обновлением всегда делайте бэкап. Полный сценарий, откат и восстановление —
в [README.md](../README.md#обновление).
