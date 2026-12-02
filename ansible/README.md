# Установка через Ansible

Вариант для тех, кто держит несколько серверов или хочет воспроизводимую установку.

## Что нужно

- Ansible на машине, откуда ставите (`ansible-core`).
- SSH-доступ на сервер с sudo без пароля или с `--ask-become-pass`.
- Deploy key от GitHub с доступом на чтение к репозиторию.

```bash
python3 -m venv .venv
. .venv/bin/activate
pip install ansible-core
```

## Inventory

```bash
cp ansible/inventory.example.ini ansible/inventory.ini
nano ansible/inventory.ini
```

Укажите хост, пользователя и путь к deploy-ключу:

```ini
[vault]
192.168.1.10 ansible_user=ubuntu ansible_ssh_private_key_file=~/.ssh/id_ed25519

[vault:vars]
vault_repo_key=~/.ssh/vault_deploy
app_port=8080
vault_site_address=":80"
```

## Запуск

```bash
ansible-playbook -i ansible/inventory.ini ansible/playbook.yml --ask-become-pass
```

Playbook ставит Docker, копирует ключ, клонирует репозиторий, генерирует `.env`, собирает
образы, поднимает стек, ждёт health и настраивает ufw.

Повторный запуск идемпотентен: существующий `.env` и клон не перезаписываются, выполняется
только `docker compose up -d --build`.

## HTTPS

Укажите домен и порт 80:

```ini
[vault:vars]
vault_site_address=vault.example.com
app_port=80
cookie_secure=true
allowed_origins=https://vault.example.com
```

Caddy получит сертификат Let's Encrypt. DNS A-запись должна указывать на сервер, порт 80
должен быть доступен из интернета.
