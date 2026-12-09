import { useEffect, useRef, useState } from 'react';
import { api, describeError } from '../api';
import { prepareAvatar } from '../avatar';
import { Modal } from './Modal';
import { MODE_LABELS, TERMS } from '../i18n';
import type { User, UserSettings } from '../types';
import { IconSpinner, XIcon } from '../icons';
import { AvatarContent } from './AvatarContent';

type Section = 'profile' | 'appearance' | 'editor' | 'about';

type Props = {
  user: User;
  onClose: () => void;
  onPreview: (settings: UserSettings) => void;
  onSaved: (settings: UserSettings, name: string) => void;
  onUserChanged: (user: User) => void;
};

const SECTIONS: { id: Section; label: string }[] = [
  { id: 'profile', label: 'Профиль' },
  { id: 'appearance', label: 'Внешний вид' },
  { id: 'editor', label: 'Редактор' },
  { id: 'about', label: 'О приложении' },
];

export function SettingsDialog({ user, onClose, onPreview, onSaved, onUserChanged }: Props) {
  const userName = user.name;
  const userEmail = user.email;
  const [section, setSection] = useState<Section>('profile');
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [initial, setInitial] = useState<UserSettings | null>(null);
  const [version, setVersion] = useState<{ version: string; commit: string; node: string } | null>(
    null,
  );

  const [profileName, setProfileName] = useState(userName);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [nextPassword, setNextPassword] = useState('');
  const [passwordBusy, setPasswordBusy] = useState(false);

  const [avatarUpdatedAt, setAvatarUpdatedAt] = useState(user.avatarUpdatedAt);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [settingsResponse, versionResponse] = await Promise.all([
          api.settings(),
          api.version(),
        ]);
        if (cancelled) return;
        setSettings(settingsResponse.settings);
        setInitial(settingsResponse.settings);
        onPreview(settingsResponse.settings);
        setVersion(versionResponse);
      } catch (err) {
        if (!cancelled) setError(describeError(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [onPreview]);

  useEffect(() => {
    if (settings) onPreview(settings);
  }, [settings, onPreview]);

  function patchAppearance<K extends keyof UserSettings['appearance']>(
    key: K,
    value: UserSettings['appearance'][K],
  ) {
    setSettings((current) =>
      current ? { ...current, appearance: { ...current.appearance, [key]: value } } : current,
    );
  }

  function patchEditor<K extends keyof UserSettings['editor']>(
    key: K,
    value: UserSettings['editor'][K],
  ) {
    setSettings((current) =>
      current ? { ...current, editor: { ...current.editor, [key]: value } } : current,
    );
  }

  async function save() {
    if (!settings || saving) return;
    setSaving(true);
    setError(null);
    try {
      const saved = await api.saveSettings(settings);
      const name = profileName.trim() || userName;
      if (name !== userName) {
        await api.updateProfile(name);
      }
      onSaved(saved.settings, name);
      onClose();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setSaving(false);
    }
  }

  async function changePassword() {
    if (passwordBusy) return;
    setPasswordBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await api.changePassword(currentPassword, nextPassword);
      setCurrentPassword('');
      setNextPassword('');
      setNotice(
        result.sessionsRevoked > 0
          ? `Пароль изменён. Завершено других сессий: ${result.sessionsRevoked}`
          : 'Пароль изменён',
      );
    } catch (err) {
      setError(describeError(err));
    } finally {
      setPasswordBusy(false);
    }
  }

  async function applyAvatar(file: File | undefined) {
    if (!file || avatarBusy) return;
    setAvatarBusy(true);
    setError(null);
    setNotice(null);
    try {
      let blob: Blob;
      try {
        blob = await prepareAvatar(file);
      } catch {
        throw new Error('Не удалось обработать изображение. Выберите файл JPG, PNG или WebP.');
      }
      const result = await api.uploadAvatar(blob);
      setAvatarUpdatedAt(result.user.avatarUpdatedAt);
      onUserChanged({ ...user, ...result.user });
      setNotice('Аватар обновлён');
    } catch (err) {
      setError(describeError(err));
    } finally {
      setAvatarBusy(false);
    }
  }

  async function removeAvatar() {
    if (avatarBusy) return;
    setAvatarBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await api.deleteAvatar();
      setAvatarUpdatedAt(result.user.avatarUpdatedAt);
      onUserChanged({ ...user, ...result.user });
      setNotice('Аватар удалён');
    } catch (err) {
      setError(describeError(err));
    } finally {
      setAvatarBusy(false);
    }
  }

  function close() {
    if (initial) onPreview(initial);
    onClose();
  }

  return (
    <Modal ariaLabel="Настройки" onClose={close} className="settings">
        <div className="modal-head">
          <div>
            <h2>Настройки</h2>
            <p>{userEmail}</p>
          </div>
          <button className="icon-btn" onClick={close} aria-label="Закрыть">
            <XIcon />
          </button>
        </div>

        {error && <div className="form-error settings-error">{error}</div>}
        {notice && <div className="settings-notice">{notice}</div>}

        {loading || !settings ? (
          <div className="settings-loading">
            <IconSpinner className="spin" /> Загружаю настройки…
          </div>
        ) : (
          <div className="settings-layout">
            <nav className="settings-nav" aria-label="Разделы настроек">
              {SECTIONS.map((item) => (
                <button
                  key={item.id}
                  className={section === item.id ? 'active' : ''}
                  onClick={() => setSection(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </nav>

            <div className="settings-content">
              {section === 'profile' && (
                <section className="settings-section">
                  <h3>Профиль</h3>
                  <label className="field">
                    <span>Имя</span>
                    <input
                      value={profileName}
                      onChange={(event) => setProfileName(event.target.value)}
                      maxLength={120}
                    />
                  </label>
                  <label className="field">
                    <span>Email</span>
                    <input value={userEmail} readOnly disabled />
                  </label>

                  <div className="settings-avatar">
                    <span className="settings-avatar-preview">
                      <AvatarContent
                        person={{
                          id: user.id,
                          name: profileName.trim() || userName,
                          avatarUpdatedAt,
                        }}
                      />
                    </span>
                    <div className="settings-avatar-actions">
                      <strong>Аватар</strong>
                      <div className="settings-avatar-buttons">
                        <button
                          type="button"
                          className="btn"
                          onClick={() => avatarInputRef.current?.click()}
                          disabled={avatarBusy}
                        >
                          {avatarBusy && <IconSpinner className="spin" />}
                          {avatarUpdatedAt ? 'Заменить' : 'Загрузить'}
                        </button>
                        {avatarUpdatedAt && (
                          <button
                            type="button"
                            className="btn ghost"
                            onClick={() => void removeAvatar()}
                            disabled={avatarBusy}
                          >
                            Удалить
                          </button>
                        )}
                      </div>
                      <p className="settings-hint">JPG, PNG или WebP до 2 МБ.</p>
                      <input
                        ref={avatarInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        hidden
                        onChange={(event) => {
                          const file = event.target.files?.[0];
                          event.target.value = '';
                          void applyAvatar(file);
                        }}
                      />
                    </div>
                  </div>

                  <h3 className="settings-subhead">Смена пароля</h3>
                  <label className="field">
                    <span>Текущий пароль</span>
                    <input
                      type="password"
                      value={currentPassword}
                      onChange={(event) => setCurrentPassword(event.target.value)}
                      autoComplete="current-password"
                    />
                  </label>
                  <label className="field">
                    <span>Новый пароль</span>
                    <input
                      type="password"
                      value={nextPassword}
                      onChange={(event) => setNextPassword(event.target.value)}
                      autoComplete="new-password"
                    />
                  </label>
                  <button
                    className="btn"
                    onClick={() => void changePassword()}
                    disabled={passwordBusy || !currentPassword || nextPassword.length < 8}
                  >
                    {passwordBusy && <IconSpinner className="spin" />}
                    Сменить пароль
                  </button>
                  <p className="settings-hint">
                    Другие сессии будут завершены, текущая останется активной.
                  </p>
                </section>
              )}

              {section === 'appearance' && (
                <section className="settings-section">
                  <h3>Внешний вид</h3>

                  <div className="settings-row">
                    <div>
                      <strong>Тема</strong>
                      <p className="settings-hint">Тёмная, светлая или как в системе</p>
                    </div>
                    <div className="segmented">
                      <button
                        className={settings.appearance.theme === 'dark' ? 'active' : ''}
                        onClick={() => patchAppearance('theme', 'dark')}
                      >
                        Тёмная
                      </button>
                      <button
                        className={settings.appearance.theme === 'light' ? 'active' : ''}
                        onClick={() => patchAppearance('theme', 'light')}
                      >
                        Светлая
                      </button>
                      <button
                        className={settings.appearance.theme === 'system' ? 'active' : ''}
                        onClick={() => patchAppearance('theme', 'system')}
                      >
                        Система
                      </button>
                    </div>
                  </div>

                  <div className="settings-row">
                    <div>
                      <strong>Акцентный цвет</strong>
                      <p className="settings-hint">Кнопки, ссылки, выделение</p>
                    </div>
                    <div className="accent-swatches" role="group" aria-label="Акцентный цвет">
                      {[
                        { id: 'teal' as const, label: 'Тил', color: '#2dd4bf' },
                        { id: 'blue' as const, label: 'Синий', color: '#60a5fa' },
                        { id: 'violet' as const, label: 'Фиолетовый', color: '#a78bfa' },
                        { id: 'amber' as const, label: 'Янтарный', color: '#fbbf24' },
                      ].map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          className={
                            settings.appearance.accent === item.id
                              ? 'accent-swatch active'
                              : 'accent-swatch'
                          }
                          style={{ backgroundColor: item.color }}
                          aria-label={item.label}
                          aria-pressed={settings.appearance.accent === item.id}
                          title={item.label}
                          onClick={() => patchAppearance('accent', item.id)}
                        />
                      ))}
                    </div>
                  </div>

                  <div className="settings-row">
                    <div>
                      <strong>Плотность</strong>
                      <p className="settings-hint">Отступы в дереве и списках</p>
                    </div>
                    <div className="segmented">
                      <button
                        className={settings.appearance.density === 'comfort' ? 'active' : ''}
                        onClick={() => patchAppearance('density', 'comfort')}
                      >
                        Комфорт
                      </button>
                      <button
                        className={settings.appearance.density === 'compact' ? 'active' : ''}
                        onClick={() => patchAppearance('density', 'compact')}
                      >
                        Компактно
                      </button>
                    </div>
                  </div>

                  <div className="settings-row">
                    <div>
                      <strong>Шрифт чтения</strong>
                      <p className="settings-hint">Заметки и Live preview</p>
                    </div>
                    <div className="segmented">
                      <button
                        className={settings.appearance.fontFamily === 'sans' ? 'active' : ''}
                        onClick={() => patchAppearance('fontFamily', 'sans')}
                      >
                        Sans
                      </button>
                      <button
                        className={settings.appearance.fontFamily === 'serif' ? 'active' : ''}
                        onClick={() => patchAppearance('fontFamily', 'serif')}
                      >
                        Serif
                      </button>
                      <button
                        className={settings.appearance.fontFamily === 'mono' ? 'active' : ''}
                        onClick={() => patchAppearance('fontFamily', 'mono')}
                      >
                        Mono
                      </button>
                    </div>
                  </div>

                  <div className="settings-row">
                    <div>
                      <strong>Межстрочный интервал</strong>
                      <p className="settings-hint">Плотность текста в заметке</p>
                    </div>
                    <div className="segmented">
                      <button
                        className={settings.appearance.lineHeight === 'compact' ? 'active' : ''}
                        onClick={() => patchAppearance('lineHeight', 'compact')}
                      >
                        Плотно
                      </button>
                      <button
                        className={settings.appearance.lineHeight === 'normal' ? 'active' : ''}
                        onClick={() => patchAppearance('lineHeight', 'normal')}
                      >
                        Обычно
                      </button>
                      <button
                        className={settings.appearance.lineHeight === 'relaxed' ? 'active' : ''}
                        onClick={() => patchAppearance('lineHeight', 'relaxed')}
                      >
                        Свободно
                      </button>
                    </div>
                  </div>

                  <label className="field range-field">
                    <span>Размер текста · {settings.appearance.editorFont}px</span>
                    <input
                      type="range"
                      min={13}
                      max={22}
                      value={settings.appearance.editorFont}
                      onChange={(event) =>
                        patchAppearance('editorFont', Number(event.target.value))
                      }
                    />
                  </label>

                  <label className="field range-field">
                    <span>Ширина текста · {settings.appearance.contentWidth}px</span>
                    <input
                      type="range"
                      min={640}
                      max={1100}
                      step={20}
                      value={settings.appearance.contentWidth}
                      onChange={(event) =>
                        patchAppearance('contentWidth', Number(event.target.value))
                      }
                    />
                  </label>
                </section>
              )}

              {section === 'editor' && (
                <section className="settings-section">
                  <h3>Редактор</h3>

                  <label className="field">
                    <span>Режим по умолчанию</span>
                    <select
                      value={settings.editor.defaultMode}
                      onChange={(event) =>
                        patchEditor(
                          'defaultMode',
                          event.target.value as UserSettings['editor']['defaultMode'],
                        )
                      }
                    >
                      <option value="reading">{MODE_LABELS.reading}</option>
                      <option value="live">{MODE_LABELS.live}</option>
                      <option value="source">{MODE_LABELS.source}</option>
                    </select>
                  </label>

                  <label className="check">
                    <input
                      type="checkbox"
                      checked={settings.editor.spellcheck}
                      onChange={(event) => patchEditor('spellcheck', event.target.checked)}
                    />
                    <span>Проверка орфографии в редакторе</span>
                  </label>

                  <label className="check">
                    <input
                      type="checkbox"
                      checked={settings.editor.wikiAutocomplete}
                      onChange={(event) => patchEditor('wikiAutocomplete', event.target.checked)}
                    />
                    <span>Автодополнение ссылок `[[`</span>
                  </label>

                  <label className="check">
                    <input
                      type="checkbox"
                      checked={settings.editor.confirmMove}
                      onChange={(event) => patchEditor('confirmMove', event.target.checked)}
                    />
                    <span>Спрашивать подтверждение при перемещении заметки</span>
                  </label>

                  <label className="check">
                    <input
                      type="checkbox"
                      checked={settings.notifications.toasts}
                      onChange={(event) =>
                        setSettings((current) =>
                          current
                            ? {
                                ...current,
                                notifications: {
                                  ...current.notifications,
                                  toasts: event.target.checked,
                                },
                              }
                            : current,
                        )
                      }
                    />
                    <span>Показывать уведомления о сохранении и синхронизации</span>
                  </label>
                </section>
              )}

              {section === 'about' && (
                <section className="settings-section">
                  <h3>О приложении</h3>
                  <div className="about-grid">
                    <span>Версия</span>
                    <strong>{version?.version ?? '—'}</strong>
                    <span>Коммит</span>
                    <strong className="settings-mono">{version?.commit ?? '—'}</strong>
                    <span>Node.js</span>
                    <strong className="settings-mono">{version?.node ?? '—'}</strong>
                  </div>
                  <p className="settings-hint">
                    Vault — база знаний на git. Заметки хранятся в {TERMS.repositoryPlural}, база данных — лишь
                    индекс и её можно пересобрать.
                  </p>
                  <a
                    className="btn"
                    href="https://github.com/nikolayblazhko/knowledge_vault"
                    target="_blank"
                    rel="noreferrer"
                  >
                    {TERMS.repository} на GitHub
                  </a>
                </section>
              )}
            </div>
          </div>
        )}

        <div className="settings-actions">
          <button className="btn" onClick={close} disabled={saving}>
            Отмена
          </button>
          <button className="btn primary" onClick={() => void save()} disabled={saving || loading}>
            {saving && <IconSpinner className="spin" />}
            Сохранить
          </button>
        </div>
    </Modal>
  );
}
