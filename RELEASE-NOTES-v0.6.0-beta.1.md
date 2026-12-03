# Vault v0.6.0-beta.1 — первая публичная бета

**Self-hosted база знаний, где заметки остаются markdown-файлами в git.**

Vault — веб-интерфейс к обычному git-репозиторию: каждое сохранение создаёт коммит, историю
можно посмотреть и откатить, а файлы — открыть в Obsidian, VS Code или любом другом редакторе.
Postgres хранит только поисковый индекс и его можно пересобрать из репозитория.

## Что нового

- **Редактор:** markdown-панель в Live/Source, вставка изображений из буфера, плавающий тулбар
  по выделению, таблицы, callouts и frontmatter как блоки.
- **Навигация:** вкладки с восстановлением, поиск `Ctrl+K`, быстрый переход `Ctrl+O`, палитра `Ctrl+P`,
  обратные ссылки, упоминания, оглавление с активным заголовком и переход к строке источника.
- **Интерфейс:** тёмная/светлая/системная тема, четыре акцента, шрифт чтения и интервал,
  split view, режим фокуса, лайтбокс, копирование кода, мобильный drawer и ресайз панелей.
- **Git и эксплуатация:** коммит на сохранение, очередь push с ретраями, блокировки,
  история с diff и восстановлением, HTTPS через Caddy, бэкапы, восстановление, Ansible.
- **Структура:** папки, переименование, drag&drop, удаление и автоматическое обновление
  wiki- и относительных ссылок.

## Установка

Нужны Linux-сервер с Docker, 2 vCPU / 4 ГБ RAM и доступ к репозиторию исходников (сейчас он
приватный). Пошаговая инструкция — в [INSTALL.md](INSTALL.md).

```bash
sudo mkdir -p /opt/vault && sudo chown "$USER":"$USER" /opt/vault
git clone --branch v0.6.0-beta.1 --depth 1 \
  https://github.com/nikolayblazhko/knowledge_vault.git /opt/vault
# приватный репозиторий: username + personal access token с правом repo read
cd /opt/vault
./scripts/init.sh
nano .env
docker compose up -d --build
./scripts/smoke.sh
```

Откройте `http://IP_СЕРВЕРА:8080`, зарегистрируйтесь и подключите репозиторий с заметками.
Для HTTPS укажите домен в `VAULT_SITE_ADDRESS`; Caddy получит сертификат сам.

## Обновление

Сделайте бэкап, затем:

```bash
cd /opt/vault
./scripts/backup.sh /var/backups/vault
git fetch --tags --depth 1
git checkout v0.6.0-beta.1
docker compose up -d --build
```

Миграции применяются автоматически при старте API.

## Ограничения беты

- У каждого пользователя личное пространство; приглашений и общих workspace нет (M3).
- Регистрация открыта; админ-панели и закрытия регистрации пока нет.
- Нет сброса пароля, смены email и удаления аккаунта из интерфейса.
- Нет тегов, свойств, шаблонов, daily notes и графа связей — M2.5.
- Черновики живут в `localStorage` и не синхронизируются между устройствами.
- LFS не включён, лимит вложения — 25 МБ.
- Очередь push работает внутри процесса API.
- Нет публичных share-ссылок и публикации — M4.

## Лицензия

Проект распространяется под [Apache License 2.0](LICENSE).
Copyright 2026 Nikolay Blazhko; см. [NOTICE](NOTICE).

## Проверено

Типы и сборка, API- и UI-сценарии на локальном Postgres и в headless Chrome, скрипты
обслуживания, Ansible `--syntax-check`. Финальный Docker-прогон на чистом сервере —
в [BETA-RELEASE.md](BETA-RELEASE.md).

**Full Changelog:**
https://github.com/nikolayblazhko/knowledge_vault/compare/v0.5.0-beta.1...v0.6.0-beta.1
