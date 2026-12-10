# UI/UX-аудит Vault — Структурированное ТЗ для разработчика

---

## КРИТИЧЕСКИЕ ПРОБЛЕМЫ (Этап 1)

---

### [overlays.css] → Мобильный сдвиг контента вправо

**Проблема:** На 390px контент смещён вправо на ширину сайдбара. Правило `@media (max-width: 900px)` устанавливает `grid-template-columns: 0 var(--sidebar-width, 220px) minmax(0, 1fr)`, и оно побеждает над правилом `@media (max-width: 700px)` с `grid-template-columns: 0 0 minmax(0, 1fr)`, потому что оба применяются на 390px, но 900px-правило идёт позже в каскаде (в блоке `/* ---------- panel resize ---------- */`).

**Точное решение:**

В `overlays.css` найти блок `/* ---------- panel resize ---------- */` и переставить медиазапросы так, чтобы `max-width: 700px` шёл **после** `max-width: 900px`:

```css
/* Текущий порядок (НЕВЕРНЫЙ): */
@media (max-width: 900px) {
  .shell {
    grid-template-columns: 0 var(--sidebar-width, 220px) minmax(0, 1fr);
  }
}

@media (max-width: 700px) {
  .shell {
    grid-template-columns: 0 0 minmax(0, 1fr);
  }
  /* ... */
}
```

Убедиться, что в итоговом CSS порядок такой:
1. `@media (max-width: 900px)` — `grid-template-columns: 0 var(--sidebar-width, 220px) minmax(0, 1fr)`
2. `@media (max-width: 700px)` — `grid-template-columns: 0 0 minmax(0, 1fr)`

Дополнительно: в `overlays.css` в начале файла есть ещё один блок `@media (max-width: 900px)` для `.shell` (в секции `/* ---------- responsive ---------- */`). Убедиться, что он не дублирует конфликтующее правило. Оставить только одно объявление `.shell` на 900px.

**Что не сломать:** Мобильный off-canvas сайдбар (`.sidebar.mobile-open` с `transform: translateX(0)`), `.mobile-scrim`, `z-index` оверлеев.

---

### [overlays.css] → Мобильная заметка: контент обрезается справа

**Проблема:** На скриншоте `mobile-note.png` текст заметки («Глубокая вложенность», навигация «Предыдущая/Следующая») обрезается по правому краю — контент не помещается в видимую область из-за сдвига сетки.

**Точное решение:** Исправляется автоматически после фикса сетки выше. Дополнительно проверить:

```css
@media (max-width: 700px) {
  .note-wrap {
    padding: 18px 16px 90px; /* уже есть, убедиться что применяется */
  }
  
  .wiki-page-nav {
    flex-direction: column;
    gap: 8px;
  }
  
  .wiki-page-nav button {
    max-width: 100%;
  }
}
```

**Что не сломать:** Отступы `.note-wrap` на десктопе, `max-width` контента.

---

### [overlays.css] → Мобильный поиск: поле ввода и фильтры обрезаются

**Проблема:** На `mobile-search.png` поле поиска и чипы фильтров обрезаются по правому краю.

**Точное решение:** После фикса сетки добавить в `@media (max-width: 700px)`:

```css
@media (max-width: 700px) {
  .search-page-form {
    max-width: 100%;
  }
  
  .search-page-input {
    width: 100%;
  }
  
  .search-page-folders {
    flex-wrap: wrap;
    overflow: visible;
  }
  
  .search-page-scope {
    flex-wrap: wrap;
  }
}
```

**Что не сломать:** Десктопный `max-width: 900px` для `.search-page-form`.

---

## ВЫСОКИЙ ПРИОРИТЕТ (Этап 2)

---

### [shell.css] → Sidebar: отсутствует hover-состояние у `.side-nav-item` с активным счётчиком

**Проблема:** При hover на `.side-nav-item` иконка меняет цвет, но счётчик `<span>` остаётся `var(--faint)` — нет визуальной связности.

**Точное решение:**

```css
.side-nav-item:hover span {
  color: var(--muted);
}

.side-nav-item.active span {
  color: var(--accent);
  background: rgba(45, 212, 191, 0.15);
  border-radius: 999px;
  padding: 0 5px;
  font-size: var(--fs-xs);
  line-height: 16px;
}
```

**Что не сломать:** Существующий `.side-nav-item.active` с `box-shadow: inset 2px 0 0 var(--accent)`.

---

### [shell.css] → FileTree: состояние loading не имеет минимальной высоты

**Проблема:** При `loading=true` дерево показывает `<TreeSkeleton />`, но контейнер `.tree` схлопывается, если скелетон рендерится быстро — визуальный прыжок.

**Точное решение:**

```css
.tree {
  flex: 1;
  overflow: auto;
  padding: 6px 0 20px;
  min-height: 120px; /* добавить */
}
```

**Что не сломать:** Виртуальный скролл — `min-height` не влияет на расчёт `range` в `FileTree.tsx`.

---

### [knowledge.css] → KnowledgeHome: пустое состояние коллекций не имеет иконки

**Проблема:** Блок `.knowledge-empty` («Папок пока нет») отображается как plain-текст без визуального акцента. На скриншоте `desktop-home.png` пустое состояние папки `_attachments` выглядит невыразительно.

**Точное решение:**

В `KnowledgeHome.tsx` пустое состояние коллекций уже есть в JSX. Добавить стиль:

```css
.knowledge-empty {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  padding: 18px;
  border: 1px dashed var(--border);
  border-radius: 7px;
  color: var(--muted);
  font-size: var(--fs-sm);
  line-height: 1.55;
}
```

(Убрать конфликт с текущим объявлением — оно уже есть, но без `flex-direction: column` и `gap`.)

**Что не сломать:** `.knowledge-loading` — отдельный класс, не затрагивается.

---

### [overlays.css] → ContextPanel: пустое состояние «В заметке нет заголовков»

**Проблема:** На `desktop-note.png` текст «В заметке нет заголовков» и путь к файлу отображаются мелким шрифтом без визуального разделения — низкая читаемость.

**Точное решение:**

```css
.context-empty {
  padding: 14px 8px;
  color: var(--faint);
  font-size: var(--fs-sm); /* было var(--fs-sm), оставить */
  line-height: 1.6;
  text-align: center; /* добавить */
}

/* Добавить новый класс для footnote в панели контекста */
.context-footnote {
  margin-top: 14px;
  padding: 8px;
  border-top: 1px solid var(--border-soft);
  color: var(--faint);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: var(--fs-xs);
  overflow-wrap: anywhere;
  word-break: break-all; /* добавить для длинных путей */
}
```

**Что не сломать:** `.context-empty.small` — отдельный модификатор.

---

### [overlays.css] → SettingsDialog: disabled-состояние кнопки «Сменить пароль»

**Проблема:** На `desktop-settings.png` кнопка «Сменить пароль» при пустых полях визуально неотличима от активной — `opacity: 0.45` на `.btn:disabled` применяется, но кнопка выглядит как обычная серая кнопка без явного сигнала «недоступно».

**Точное решение:**

```css
/* В base.css — уже есть .btn:disabled { opacity: 0.45 } */
/* Добавить cursor для ясности: */
.btn:disabled {
  opacity: 0.45;
  cursor: not-allowed; /* изменить с default на not-allowed */
  pointer-events: auto; /* чтобы cursor работал */
}
```

**Что не сломать:** Логика `disabled={passwordBusy || !currentPassword || nextPassword.length < 8}` в `SettingsDialog.tsx` — не трогать.

---

## СРЕДНИЙ ПРИОРИТЕТ (Этап 3)

---

### [knowledge.css] → FolderTocPage: текст в `.folder-toc-note` (info-блок) разбит на колонки

**Проблема:** На `desktop-folder.png` текст «Порядок, видимость и описание хранятся в скрытом `.folder.md` и коммитятся в git.» разбит на две колонки из-за `grid-template-columns` родителя `.folder-toc-settings`. Текст нечитаем.

**Точное решение:**

В `FolderTocPage.tsx` класс `.folder-toc-note` используется для двух разных элементов: строки таблицы (кнопка) и информационного блока. Информационный блок — `<div className="folder-toc-note">`. Переименовать его класс на `folder-toc-info` и добавить стиль:

```css
.folder-toc-info {
  margin-top: 13px;
  padding: 9px;
  border: 1px solid var(--accent-border);
  border-radius: 5px;
  background: var(--accent-panel);
  color: var(--accent-panel-text);
  font-size: var(--fs-xs);
  line-height: 1.6;
  /* Убрать display: grid — наследуется от родителя */
  display: block;
}

.folder-toc-info code {
  color: var(--accent);
}
```

В `FolderTocPage.tsx` заменить:
```tsx
<div className="folder-toc-note">Порядок...
```
на:
```tsx
<div className="folder-toc-info">Порядок...
```

**Что не сломать:** `.folder-toc-note` как кнопка строки таблицы — отдельный элемент `<button className="folder-toc-note">`.

---

### [shell.css] → TabsBar: кнопка закрытия вкладки не имеет достаточной touch-зоны

**Проблема:** `.tab-close` имеет размер 18×18px — меньше рекомендуемых 44×44px для touch. На мобильных устройствах (хотя TabsBar скрыт на 700px) при 900px это проблема.

**Точное решение:**

```css
.tab-close {
  width: 20px;  /* было 18px */
  height: 20px; /* было 18px */
  display: grid;
  place-items: center;
  border-radius: 4px;
  color: var(--faint);
  opacity: 0;
  flex: none;
  /* Увеличить зону клика через padding без изменения визуального размера */
  padding: 2px;
  margin: -2px;
}
```

**Что не сломать:** Анимация `opacity: 0` → `opacity: 1` при hover/active на вкладке.

---

### [overlays.css] → SearchBox: состояние loading — спиннер «…» не информативен

**Проблема:** В `SearchPage.tsx` при загрузке показывается `<span className="search-page-spinner">…</span>` — три точки без анимации выглядят как статичный текст.

**Точное решение:**

```css
.search-page-spinner {
  color: var(--accent);
  font-size: var(--fs-body);
  animation: search-pulse 1s ease-in-out infinite; /* добавить */
}

@keyframes search-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.3; }
}
```

**Что не сломать:** `@media (prefers-reduced-motion: reduce)` уже глобально отключает анимации — работает корректно.

---

### [knowledge.css] → AdminPage: метрики на `desktop-org-admin.png` — карточки участников/репозиториев без hover

**Проблема:** Карточки `.admin-metric` с цифрами «1 участник», «1 репозиторий», «0 приглашений» не имеют hover-состояния, хотя визуально похожи на кликабельные элементы.

**Точное решение:**

```css
/* Уже есть .admin-metric-link с hover. Для некликабельных карточек добавить явный cursor: */
.admin-metric:not(.admin-metric-link) {
  cursor: default;
}

/* Усилить визуальное разделение карточек */
.admin-metric {
  /* существующие стили + */
  transition: border-color 120ms ease;
}
```

**Что не сломать:** `.admin-metric-link:hover` — существующий стиль для кликабельных метрик.

---

### [base.css] → Форма входа: поле Email в фокусе — outline поверх border

**Проблема:** На `login-1440.png` активное поле Email имеет `border-color: var(--accent-line)` + `box-shadow: 0 0 0 3px rgba(45,212,191,0.08)` из `.field input:focus`, но глобальный `:focus-visible` добавляет ещё `outline: 2px solid var(--accent)`. Итого — двойная обводка.

**Точное решение:**

```css
.field input:focus-visible {
  outline: none; /* отключить глобальный outline для полей внутри .field */
  /* box-shadow из .field input:focus уже даёт достаточный фокус-индикатор */
}
```

**Что не сломать:** Глобальный `:focus-visible` для кнопок, ссылок и других интерактивных элементов — не затрагивается, правило специфично для `input` внутри `.field`.

---

## НИЗКИЙ ПРИОРИТЕТ / КОСМЕТИКА (Этап 4)

---

### [shell.css] → Topbar: `.sync-indicator` — точка синхронизации слишком мала на мобильном

**Проблема:** На `mobile-home.png` индикатор синхронизации (зелёная точка) едва заметен рядом с контекст-свитчером.

**Точное решение:**

```css
@media (max-width: 700px) {
  .sync-indicator {
    width: 24px;
    height: 24px;
  }
  
  .sync-indicator > span {
    width: 8px;
    height: 8px;
  }
}
```

**Что не сломать:** Десктопный размер `.sync-indicator` (20×20px).

---

### [knowledge.css] → KnowledgeHome: `.knowledge-recent-meta` — дата и время чтения сливаются

**Проблема:** На `desktop-home.png` в списке «Недавно обновлено» метаданные «1 мин · 8 дек., 12:31» отображаются одинаковым цветом `var(--faint)` без разделителя — трудно различить время чтения и дату.

**Точное решение:**

```css
.knowledge-recent-meta {
  display: flex;
  gap: 10px;
  flex: none;
  margin-left: auto;
  color: var(--faint);
  font-size: var(--fs-xs);
  align-items: center; /* добавить */
}

/* Добавить разделитель между элементами */
.knowledge-recent-meta > span + span::before {
  content: '·';
  margin-right: 10px;
  color: var(--border);
}
```

**Что не сломать:** Flex-контейнер `.knowledge-recent-row` — не затрагивается.

---

### [overlays.css] → SettingsDialog: `.settings-nav button` — активный пункт не имеет left-rail акцента

**Проблема:** На `desktop-settings.png` активный пункт «Профиль» в левой навигации выделен только фоном `var(--accent-soft)` и цветом `var(--accent)` — нет левой полосы, как в `.side-nav-item.active` и `.ribbon-nav.active`.

**Точное решение:**

```css
.settings-nav button.active {
  background: var(--accent-soft);
  color: var(--accent);
  box-shadow: inset 2px 0 0 var(--accent); /* добавить — консистентно с side-nav */
}
```

**Что не сломать:** Существующий hover `.settings-nav button:hover`.

---

### [overlays.css] → ContextPanel: resize-handle не имеет визуального индикатора при hover

**Проблема:** `.resize-handle::after` показывает линию только при hover или `body.resizing`, но зона клика 7px слишком узкая и не очевидна пользователю.

**Точное решение:**

```css
.resize-handle {
  /* существующие стили + */
  opacity: 0;
  transition: opacity 150ms ease;
}

/* Показывать handle при hover на родительском элементе */
.sidebar:hover .sidebar-resize,
.context-panel:hover .panel-resize {
  opacity: 1;
}

.resize-handle:hover {
  opacity: 1;
}
```

**Что не сломать:** `body.resizing` — глобальный класс для активного resize, не затрагивается.

---

### [base.css] → Кнопка `.btn` — отсутствует явный focus-visible стиль

**Проблема:** Глобальный `:focus-visible` даёт `outline: 2px solid var(--accent)`, но для `.btn.primary` на тёмном фоне акцентный outline сливается с акцентным фоном кнопки.

**Точное решение:**

```css
.btn.primary:focus-visible {
  outline: 2px solid var(--text);
  outline-offset: 2px;
}
```

**Что не сломать:** Остальные состояния `.btn.primary` (hover, disabled).

---

### [knowledge.css] → SearchPage: `.filter-chip` — отсутствует hover для неактивных чипов

**Проблема:** Чипы «Везде», «_attachments», «guides» не имеют hover-состояния — пользователь не понимает, что они кликабельны.

**Точное решение:**

```css
.filter-chip:hover:not(.active) {
  border-color: var(--border);
  background: var(--bg-elev);
  color: var(--text-2);
}
```

**Что не сломать:** `.filter-chip.active` — не затрагивается.

---

## ПОРЯДОК ВНЕДРЕНИЯ

### Этап 1 — Критичные (блокируют использование на мобильных)
1. **[overlays.css]** — Фикс каскада медиазапросов `.shell` (сдвиг контента на 390px)
2. **[overlays.css]** — Мобильный поиск: `flex-wrap` для `.search-page-folders` и `.search-page-scope`

### Этап 2 — Высокий приоритет (состояния элементов)
3. **[overlays.css]** — `wiki-page-nav` на мобильном: `flex-direction: column`
4. **[base.css]** — `.btn:disabled` → `cursor: not-allowed`
5. **[overlays.css]** — `.context-footnote` → `word-break: break-all`

### Этап 3 — Средний приоритет (читаемость и консистентность)
6. **[knowledge.css]** — `FolderTocPage`: переименовать `.folder-toc-note` (info-блок) → `.folder-toc-info`, добавить `display: block`
7. **[base.css]** — `.field input:focus-visible` → `outline: none` (убрать двойную обводку)
8. **[knowledge.css]** — `.search-page-spinner` → анимация пульсации

### Этап 4 — Косметика (визуальная консистентность)
9. **[overlays.css]** — `.settings-nav button.active` → `box-shadow: inset 2px 0 0 var(--accent)`
10. **[shell.css]** — `.side-nav-item.active span` → акцентный счётчик; `.filter-chip:hover` → hover-состояние
11. **[overlays.css]** — `.resize-handle` → плавное появление при hover на родителе
12. **[base.css]** — `.btn.primary:focus-visible` → белый outline
