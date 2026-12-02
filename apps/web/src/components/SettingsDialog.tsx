import { useEffect, useState } from 'react';
import { api, describeError } from '../api';
import type { UserSettings, Vault, VaultSettingsInfo } from '../types';
import { IconSpinner, XIcon } from '../icons';

type Section = 'profile' | 'appearance' | 'editor' | 'vault' | 'about';

type Props = {
  vault: Vault;
  userName: string;
  userEmail: string;
  onClose: () => void;
  onPreview: (settings: UserSettings) => void;
  onSaved: (settings: UserSettings, name: string) => void;
  onVaultRenamed: (name: string) => void;
  onVaultSettingsSaved: (settings: VaultSettingsInfo['settings']) => void;
  onVaultDeleted: () => void;
  onRemoteDisconnected: () => void;
  onSync: () => void;
};

const SECTIONS: { id: Section; label: string }[] = [
  { id: 'profile', label: 'Профиль' },
  { id: 'appearance', label: 'Внешний вид' },
  { id: 'editor', label: 'Редактор' },
  { id: 'vault', label: 'Vault' },
  { id: 'about', label: 'О приложении' },
];

export function SettingsDialog({
  vault,
  userName,
  userEmail,
  onClose,
  onPreview,
  onSaved,
  onVaultRenamed,
  onVaultSettingsSaved,
  onVaultDeleted,
  onRemoteDisconnected,
  onSync,
}: Props) {
  const [section, setSection] = useState<Section>('profile');
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [initial, setInitial] = useState<UserSettings | null>(null);
  const [vaultInfo, setVaultInfo] = useState<VaultSettingsInfo | null>(null);
  const [version, setVersion] = useState<{ version: string; commit: string; node: string } | null>(null);

  const [profileName, setProfileName] = useState(userName);
  const [vaultName, setVaultName] = useState(vault.name);
  const [notesOnlyDefault, setNotesOnlyDefault] = useState(false);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [nextPassword, setNextPassword] = useState('');
  const [passwordBusy, setPasswordBusy] = useState(false);

  const [disconnectArmed, setDisconnectArmed] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [settingsResponse, vaultResponse, versionResponse] = await Promise.all([
          api.settings(),
          api.vaultSettings(vault.id),
          api.version(),
        ]);
        if (cancelled) return;
        setSettings(settingsResponse.settings);
        setInitial(settingsResponse.settings);
        onPreview(settingsResponse.settings);
        setVaultInfo(vaultResponse);
        setVaultName(vaultResponse.vault.name);
        setNotesOnlyDefault(vaultResponse.settings.notesOnlyDefault);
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
  }, [vault.id, onPreview]);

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

      if (profileName.trim() && profileName.trim() !== userName) {
        await api.updateProfile(profileName.trim());
      }

      if (
        vaultInfo &&
        (vaultName.trim() !== vaultInfo.vault.name ||
          notesOnlyDefault !== vaultInfo.settings.notesOnlyDefault)
      ) {
        await api.saveVaultSettings(vault.id, {
          name: vaultName.trim() || vaultInfo.vault.name,
          settings: { notesOnlyDefault },
        });
        onVaultRenamed(vaultName.trim() || vaultInfo.vault.name);
        onVaultSettingsSaved({ notesOnlyDefault });
      }

      onSaved(saved.settings, profileName.trim() || userName);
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

  async function disconnectRemote() {
    if (!disconnectArmed) {
      setDisconnectArmed(true);
      return;
    }
    try {
      await api.disconnectRemote(vault.id);
      onRemoteDisconnected();
      setVaultInfo((current) =>
        current ? { ...current, vault: { ...current.vault, repoUrl: null } } : current,
      );
      setDisconnectArmed(false);
      setNotice('Remote отключён. Коммиты остались локально.');
    } catch (err) {
      setError(describeError(err));
    }
  }

  async function deleteVault() {
    if (deleteBusy || deleteConfirm.trim() !== vault.name) return;
    setDeleteBusy(true);
    setError(null);
    try {
      await api.deleteVaultAll(vault.id, deleteConfirm.trim());
      onVaultDeleted();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setDeleteBusy(false);
    }
  }

  function close() {
    if (initial) onPreview(initial);
    onClose();
  }

  return (
    <div
      className="modal-scrim"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div className="modal settings" role="dialog" aria-modal="true" aria-label="Настройки">
        <div className="modal-head">
          <div>
            <h2>Настройки</h2>
            <p>{vault.name}</p>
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
                      <strong>Акцентный цвет</strong>
                      <p className="settings-hint">Кнопки, ссылки, выделение</p>
                    </div>
                    <div className="accent-swatches" role="group" aria-label="Акцентный цвет">
                      {[
                        { id: 'teal' as const, label: 'Тил', color: '#2dd4bf' },
                        { id: 'blue' as const, label: 'Синий', color: '#60a5fa' },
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

                  <label className="field range-field">
                    <span>Размер шрифта редактора · {settings.appearance.editorFont}px</span>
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
                      <option value="reading">Чтение</option>
                      <option value="live">Live preview</option>
                      <option value="source">Source</option>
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
                      checked={settings.notifications.toasts}
                      onChange={(event) =>
                        setSettings((current) =>
                          current
                            ? {
                                ...current,
                                notifications: { ...current.notifications, toasts: event.target.checked },
                              }
                            : current,
                        )
                      }
                    />
                    <span>Показывать уведомления о сохранении и синхронизации</span>
                  </label>
                </section>
              )}

              {section === 'vault' && (
                <section className="settings-section">
                  <h3>Vault</h3>
                  <label className="field">
                    <span>Название</span>
                    <input
                      value={vaultName}
                      onChange={(event) => setVaultName(event.target.value)}
                      maxLength={120}
                    />
                  </label>

                  <div className="settings-row">
                    <div>
                      <strong>Репозиторий</strong>
                      <p className="settings-hint settings-mono">
                        {vaultInfo?.vault.repoUrl ?? 'локальный, без remote'}
                      </p>
                    </div>
                    <span className="settings-badge">{vaultInfo?.vault.provider ?? 'local'}</span>
                  </div>

                  <div className="settings-row">
                    <div>
                      <strong>Ветка</strong>
                      <p className="settings-hint">{vaultInfo?.vault.defaultBranch ?? 'main'}</p>
                    </div>
                    <button className="btn" onClick={() => { onSync(); onClose(); }}>
                      Синхронизировать
                    </button>
                  </div>

                  <label className="check">
                    <input
                      type="checkbox"
                      checked={notesOnlyDefault}
                      onChange={(event) => setNotesOnlyDefault(event.target.checked)}
                    />
                    <span>По умолчанию показывать только `.md`</span>
                  </label>

                  {vaultInfo?.vault.sshPublicKey && (
                    <>
                      <h3 className="settings-subhead">SSH-ключ</h3>
                      <p className="settings-hint">Отпечаток: {vaultInfo.vault.sshFingerprint}</p>
                      <pre className="settings-key">{vaultInfo.vault.sshPublicKey}</pre>
                      <button
                        className="btn"
                        onClick={() => {
                          void navigator.clipboard.writeText(vaultInfo.vault.sshPublicKey ?? '');
                          setCopied(true);
                          window.setTimeout(() => setCopied(false), 1500);
                        }}
                      >
                        {copied ? 'Скопировано' : 'Скопировать ключ'}
                      </button>
                    </>
                  )}

                  <h3 className="settings-subhead">Опасная зона</h3>

                  {vaultInfo?.vault.repoUrl && (
                    <div className="danger-row">
                      <div>
                        <strong>Отключить remote</strong>
                        <p className="settings-hint">
                          Коммиты останутся локально, push перестанет работать.
                        </p>
                      </div>
                      <button className="btn danger-ghost" onClick={() => void disconnectRemote()}>
                        {disconnectArmed ? 'Подтвердить' : 'Отключить'}
                      </button>
                    </div>
                  )}

                  <div className="danger-row">
                    <div>
                      <strong>Удалить vault</strong>
                      <p className="settings-hint">
                        База и рабочая копия удаляются. Введите имя «{vault.name}» для подтверждения.
                      </p>
                    </div>
                  </div>
                  <div className="delete-row">
                    <input
                      value={deleteConfirm}
                      onChange={(event) => setDeleteConfirm(event.target.value)}
                      placeholder={vault.name}
                    />
                    <button
                      className="btn danger"
                      onClick={() => void deleteVault()}
                      disabled={deleteBusy || deleteConfirm.trim() !== vault.name}
                    >
                      {deleteBusy && <IconSpinner className="spin" />}
                      Удалить vault
                    </button>
                  </div>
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
                    Vault — база знаний на git. Заметки хранятся в репозитории, база данных — лишь
                    индекс и её можно пересобрать.
                  </p>
                  <a
                    className="btn"
                    href="https://github.com/nikolayblazhko/knowledge_vault"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Репозиторий на GitHub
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
      </div>
    </div>
  );
}
