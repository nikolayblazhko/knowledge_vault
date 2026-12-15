import { useEffect, useMemo, useState } from 'react';
import { api, describeError, type PublicOwner, type PublicSiteStatus } from '../api';
import { collectDirs, flattenNotes } from '../tree';
import type { TreeNode, Vault } from '../types';
import { CheckIcon, ExternalIcon } from '../icons';

type Props = {
  vault: Vault;
  onClose: () => void;
  onChanged?: () => void;
};

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function SiteSettingsPanel({ vault, onClose, onChanged }: Props) {
  const [owner, setOwner] = useState<PublicOwner | null>(null);
  const [status, setStatus] = useState<PublicSiteStatus | null>(null);
  const [tree, setTree] = useState<TreeNode[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [readOnly, setReadOnly] = useState(false);

  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [homePath, setHomePath] = useState('');
  const [newNotesMode, setNewNotesMode] = useState<'closed' | 'folder'>('closed');
  const [folderPaths, setFolderPaths] = useState<string[]>([]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const [publicOwner, siteStatus, treeResponse] = await Promise.all([
          api.vaultPublic(vault.id),
          api.siteStatus(vault.id).catch(() => null),
          api.tree(vault.id),
        ]);
        if (cancelled) return;
        setOwner(publicOwner);
        setStatus(siteStatus);
        setTree(treeResponse.tree);
        setTitle(publicOwner.base.title || vault.name);
        setSlug(publicOwner.base.slug);
        setHomePath(publicOwner.base.homePath ?? '');
        setNewNotesMode(publicOwner.base.newNotesMode);
        setFolderPaths(publicOwner.base.folderPaths ?? []);
        setReadOnly(false);
      } catch (err) {
        if (cancelled) return;
        // Editors can read the public status but cannot change site settings.
        try {
          const siteStatus = await api.siteStatus(vault.id);
          if (cancelled) return;
          setStatus(siteStatus);
          setReadOnly(true);
          setError('Менять настройки сайта может администратор базы знаний.');
        } catch (statusError) {
          if (!cancelled) setError(describeError(statusError));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [vault.id, vault.name]);

  const notes = useMemo(() => flattenNotes(tree), [tree]);
  const publishedNotes = useMemo(
    () => notes.filter((note) => note.published === true),
    [notes],
  );
  const dirs = useMemo(() => collectDirs(tree), [tree]);
  const site = owner?.base ?? status?.site ?? null;
  const enabled = site?.enabled === true;
  const publishedCount = owner?.base.notesCount ?? status?.stats.published ?? 0;

  function toggleFolder(path: string) {
    setFolderPaths((previous) =>
      previous.includes(path)
        ? previous.filter((item) => item !== path)
        : [...previous, path],
    );
  }

  async function save() {
    if (!owner || saving || readOnly) return;
    const cleanTitle = title.trim();
    const cleanSlug = slug.trim().toLowerCase();
    const cleanHome = homePath.trim().replace(/^\/+/, '');
    if (!cleanTitle) {
      setError('Укажите название сайта.');
      return;
    }
    if (!SLUG_RE.test(cleanSlug)) {
      setError('Адрес может содержать только строчные латинские буквы, цифры и дефисы.');
      return;
    }
    if (cleanHome && !/\.md$/i.test(cleanHome)) {
      setError('Главная страница должна быть файлом .md.');
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await api.savePublicBase(vault.id, {
        title: cleanTitle,
        description: owner.base.description,
        slug: cleanSlug,
        homePath: cleanHome || null,
        newNotesMode,
        folderPaths: newNotesMode === 'folder' ? folderPaths : [],
      });
      setOwner(saved);
      setTitle(saved.base.title);
      setSlug(saved.base.slug);
      setHomePath(saved.base.homePath ?? '');
      setNewNotesMode(saved.base.newNotesMode);
      setFolderPaths(saved.base.folderPaths ?? []);
      setNotice('Настройки сайта сохранены.');
      onChanged?.();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setSaving(false);
    }
  }

  async function toggleSite() {
    if (!owner || toggling || readOnly) return;
    setToggling(true);
    setError(null);
    setNotice(null);
    try {
      const saved = enabled
        ? await api.unpublishPublic(vault.id)
        : await api.publishPublic(vault.id);
      setOwner(saved);
      setNotice(enabled ? 'Сайт закрыт для читателей.' : 'Сайт открыт для читателей.');
      onChanged?.();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setToggling(false);
    }
  }

  if (loading) {
    return (
      <div className="settings-content site-settings-loading" aria-busy="true">
        <span className="spinner" /> Загружаю настройки сайта…
      </div>
    );
  }

  return (
    <div className="settings-content site-settings">
      <section className="settings-section">
        <h3>Сайт документации</h3>
        <p className="settings-hint">
          Публикуются только заметки с отметкой <code>publish: true</code>. Остальное
          остаётся закрытым.
        </p>

        {error && <div className="settings-error" role="alert">{error}</div>}
        {notice && (
          <div className="settings-notice" role="status">
            <CheckIcon /> {notice}
          </div>
        )}

        {!owner && !site && !error && (
          <p className="settings-hint">Сайт ещё не настроен.</p>
        )}

        {site && (
          <div className="site-status-card">
            <div className="site-status-main">
              <span className={enabled ? 'site-state open' : 'site-state'}>
                {enabled ? 'Сайт открыт' : 'Сайт закрыт'}
              </span>
              <span className="site-status-count">
                {publishedCount} из {owner?.base.totalNotesCount ?? status?.stats.total ?? notes.length} заметок
              </span>
            </div>
            {enabled && (
              <a className="site-open-link" href={site.urlPath} target="_blank" rel="noreferrer">
                Открыть сайт <ExternalIcon />
              </a>
            )}
          </div>
        )}

        {owner && (
          <>
            <div className="settings-row site-fields">
              <label className="site-field">
                <span>Название сайта</span>
                <input
                  className="inp"
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  disabled={readOnly}
                  placeholder="База знаний команды"
                />
              </label>
              <label className="site-field">
                <span>Адрес</span>
                <span className="site-slug">
                  <span className="site-slug-prefix">/pub/</span>
                  <input
                    className="inp mono"
                    value={slug}
                    onChange={(event) => setSlug(event.target.value)}
                    disabled={readOnly}
                    spellCheck={false}
                  />
                </span>
              </label>
            </div>

            <label className="site-field">
              <span>Главная страница</span>
              <input
                className="inp mono"
                value={homePath}
                onChange={(event) => setHomePath(event.target.value)}
                disabled={readOnly}
                list="site-home-candidates"
                placeholder="README.md"
                spellCheck={false}
              />
              <datalist id="site-home-candidates">
                {publishedNotes.map((note) => (
                  <option key={note.path} value={note.path}>
                    {note.title}
                  </option>
                ))}
              </datalist>
              <span className="settings-hint">
                Если главная закрыта или не найдена, сайт покажет обложку со списком разделов.
              </span>
            </label>

            <div className="settings-subhead">
              <h4>Новые заметки</h4>
              <p className="settings-hint">
                Правило применяется, когда заметка создаётся в выбранной папке. Уже
                существующие заметки не меняются.
              </p>
            </div>
            <div className="site-radio-group" role="radiogroup" aria-label="Новые заметки">
              <label className={newNotesMode === 'closed' ? 'site-radio active' : 'site-radio'}>
                <input
                  type="radio"
                  name="new-notes-mode"
                  checked={newNotesMode === 'closed'}
                  onChange={() => setNewNotesMode('closed')}
                  disabled={readOnly}
                />
                <span>
                  <b>Закрыты</b>
                  <small>Публикуются только отмеченные</small>
                </span>
              </label>
              <label className={newNotesMode === 'folder' ? 'site-radio active' : 'site-radio'}>
                <input
                  type="radio"
                  name="new-notes-mode"
                  checked={newNotesMode === 'folder'}
                  onChange={() => setNewNotesMode('folder')}
                  disabled={readOnly}
                />
                <span>
                  <b>Папка целиком</b>
                  <small>Всё из выбранных папок + отмеченные</small>
                </span>
              </label>
            </div>

            {newNotesMode === 'folder' && (
              <div className="site-folders">
                <span className="site-folders-title">Папки</span>
                {dirs.length === 0 ? (
                  <p className="settings-hint">В базе пока нет папок.</p>
                ) : (
                  <div className="site-folder-list">
                    {dirs.map((dir) => (
                      <label key={dir} className="site-folder">
                        <input
                          type="checkbox"
                          checked={folderPaths.includes(dir)}
                          onChange={() => toggleFolder(dir)}
                          disabled={readOnly}
                        />
                        <span className="mono">{dir}</span>
                      </label>
                    ))}
                  </div>
                )}
                <p className="settings-hint">
                  Заметки внутри выбранных папок появятся на сайте автоматически.
                </p>
              </div>
            )}

            <div className="settings-actions site-actions">
              <button className="btn" onClick={onClose}>
                Закрыть
              </button>
              <span className="grow" />
              <button
                className={enabled ? 'btn danger' : 'btn'}
                onClick={() => void toggleSite()}
                disabled={toggling || readOnly}
              >
                {toggling
                  ? 'Сохраняю…'
                  : enabled
                    ? 'Закрыть сайт'
                    : 'Открыть сайт'}
              </button>
              <button
                className="btn primary"
                onClick={() => void save()}
                disabled={saving || readOnly}
              >
                {saving ? 'Сохраняю…' : 'Сохранить'}
              </button>
            </div>
          </>
        )}

        {!owner && (
          <div className="settings-actions">
            <button className="btn" onClick={onClose}>
              Закрыть
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
