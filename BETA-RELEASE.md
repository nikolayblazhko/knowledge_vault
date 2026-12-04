# v0.6.3-beta.1 — инструкции и связи

**Дата:** 4 декабря 2026
**Тип:** beta / pre-release
**Тег:** `v0.6.3-beta.1`

Четвёртый публичный бета-выпуск. Основная работа — инструкции: редактирование через
конструктор, порядок шагов, связи со страницами и проверки. Прогресс выполнения убран.

> **Доступ к исходникам.** Репозиторий проекта сейчас приватный. Чтобы релиз был доступен
> тестировщикам, сделайте его публичным или добавьте их как collaborators.

## Что входит

- Редактирование существующей инструкции через конструктор: шаги, порядок, описание;
  остальной текст страницы сохраняется.
- Кнопка с карандашом «Редактировать инструкцию» прямо на странице инструкции.
- Drag&drop шагов и кнопки ↑/↓.
- Блок «Входит в инструкции» в правой панели «Связи».
- Фильтр по типу в каталоге и поиске.
- Навигация по соседним шагам на странице шага.
- Проверки инструкций в «Состоянии базы».
- Удалён прогресс выполнения инструкций.
- Исправлена очистка ссылок удалённых заметок.

## Проверено

- `npm run typecheck` — без ошибок.
- `npm run build` — API и SPA собираются.
- `bash -n` для скриптов; Ansible playbook проходит `--syntax-check`.
- API- и UI-сценарии на локальном Postgres и в headless Chrome, `scripts/smoke.sh`.
- Финальный Docker-прогон на чистом сервере — за пользователем: агенту закрыт Docker-сокет.

## Приёмка на чистом сервере

```bash
sudo apt update && sudo apt install -y ca-certificates curl git openssl
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker "$USER" && newgrp docker

sudo mkdir -p /opt/vault && sudo chown "$USER":"$USER" /opt/vault
git clone --branch v0.6.3-beta.1 --depth 1 \
  https://github.com/nikolayblazhko/knowledge_vault.git /opt/vault
# приватный репозиторий: username + personal access token с правом repo read
cd /opt/vault
./scripts/init.sh
nano .env
docker compose up -d --build
./scripts/smoke.sh
```

Ожидаемо:

- первый запуск 10–30 секунд;
- `docker compose ps` — healthy;
- `smoke.sh` печатает версию `0.6.3-beta.1` и `Smoke OK`.

Сценарий в интерфейсе:

1. Открыть инструкцию через раздел «Инструкции».
2. Нажать карандаш в панели инструкции.
3. Переставить шаги мышью и кнопками, добавить страницу, сохранить.
4. Проверить, что текст до и после `## Шаги` не изменился.
5. Открыть страницу шага — увидеть панель инструкции и переходы к соседям.
6. Открыть «Связи» на странице, входящей в инструкцию.
7. Проверить фильтр «Инструкции» в каталоге и поиске.
8. Создать инструкцию без шагов или с одним шагом и проверить «Состояние базы».
9. Убедиться, что чекбоксов и прогресса выполнения больше нет.

## Обновление с `v0.6.2-beta.1`

```bash
cd /opt/vault
./scripts/backup.sh /var/backups/vault
git fetch --tags --force
git checkout -f v0.6.3-beta.1
sed -i 's/^APP_VERSION=.*/APP_VERSION=0.6.3-beta.1/' .env
sed -i "s/^GIT_SHA=.*/GIT_SHA=$(git rev-parse --short HEAD)/" .env
docker compose up -d --build
./scripts/smoke.sh
```

## Известные ограничения

- Личное пространство у каждого пользователя; приглашений и общих workspace нет (M3).
- Прогресс инструкций не хранится.
- Конструктор меняет шаги и описание, но не заголовок существующей инструкции.
- Нет клавиатурного drag&drop.
- Нет тегов, свойств, шаблонов, daily notes и графа — M2.5.
- Черновики в `localStorage`; LFS не включён; лимит вложения 25 МБ.

## Откат

```bash
cd /opt/vault
docker compose down
./scripts/restore.sh /var/backups/vault/<последний архив> --yes
git checkout v0.6.2-beta.1
docker compose up -d --build
```

## Публикация GitHub Release

Тег `v0.6.3-beta.1` создан и отправлен. Дальше:

1. <https://github.com/nikolayblazhko/knowledge_vault/releases/new>
2. **Choose a tag:** `v0.6.3-beta.1`
3. **Release title:** `v0.6.3-beta.1 — инструкции и связи`
4. Вставьте [RELEASE-NOTES-v0.6.3-beta.1.md](RELEASE-NOTES-v0.6.3-beta.1.md).
5. Отметьте **Set as a pre-release**.
6. **Publish release**.

Бинарные файлы не нужны: GitHub добавит Source code. Docker-образы не публикуются.

## После релиза

Следующий крупный слой — командные пространства: переключатель, приглашения по ссылке,
роли и перенос vault. Затем — конфликты одновременного редактирования.
