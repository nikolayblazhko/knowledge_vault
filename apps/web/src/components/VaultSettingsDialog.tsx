import { useEffect, useState } from 'react';
import { api, describeError } from '../api';
import type { Vault, VaultSettingsInfo } from '../types';
import { IconSpinner, XIcon } from '../icons';
import { ProviderLogo } from './ProviderLogo';
import { VaultAccessDialog } from './VaultAccessDialog';
import { SiteSettingsPanel } from './SiteSettingsPanel';
import { Modal } from './Modal';
import { TERMS } from '../i18n';

export type VaultSettingsTab = 'general' | 'access' | 'git' | 'site' | 'danger';

const TABS: Array<{ id: VaultSettingsTab; label: string }> = [
  { id: 'general', label: 'Общие' },
  { id: 'access', label: 'Доступ' },
  { id: 'git', label: 'Git' },
  { id: 'site', label: 'Сайт' },
  { id: 'danger', label: 'Опасная зона' },
];

type Props = {
  vault: Vault;
  initialTab?: VaultSettingsTab;
  onClose: () => void;
  onVaultRenamed: (name: string) => void;
  onVaultSettingsSaved: (settings: VaultSettingsInfo['settings']) => void;
  onVaultDeleted: () => void;
  onRemoteDisconnected: () => void;
  onSync: () => Promise<void>;
  onSiteChanged?: () => void;
};

export function VaultSettingsDialog({
  vault,
  initialTab = 'general',
  onClose,
  onVaultRenamed,
  onVaultSettingsSaved,
  onVaultDeleted,
  onRemoteDisconnected,
  onSync,
  onSiteChanged,
}: Props) {
  const [info, setInfo] = useState<VaultSettingsInfo | null>(null);
  const [name, setName] = useState(vault.name);
  const [notesOnlyDefault, setNotesOnlyDefault] = useState(false);
  const [tab, setTab] = useState<VaultSettingsTab>(initialTab);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [disconnectArmed, setDisconnectArmed] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [accessOpen, setAccessOpen] = useState(false);
  const [accessMode, setAccessMode] = useState<'workspace' | 'restricted'>(vault.accessMode);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await api.vaultSettings(vault.id);
        if (cancelled) return;
        setInfo(response);
        setName(response.vault.name);
        setAccessMode(response.vault.accessMode);
        setNotesOnlyDefault(response.settings.notesOnlyDefault);
      } catch (err) {
        if (!cancelled) setError(describeError(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [vault.id]);

  function changeTab(next: VaultSettingsTab) {
    setTab(next);
    setError(null);
    setNotice(null);
  }

  async function save() {
    if (saving) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const cleanName = name.trim() || vault.name;
      const saved = await api.saveVaultSettings(vault.id, {
        name: cleanName,
        settings: { notesOnlyDefault },
      });
      onVaultRenamed(saved.name);
      onVaultSettingsSaved(saved.settings);
      setName(saved.name);
      setNotice('Изменения сохранены.');
    } catch (err) {
      setError(describeError(err));
    } finally {
      setSaving(false);
    }
  }

  async function syncNow() {
    if (syncing) return;
    setSyncing(true);
    setError(null);
    try {
      await onSync();
      setNotice('Синхронизация запущена.');
    } catch (err) {
      setError(describeError(err));
    } finally {
      setSyncing(false);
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
      setInfo((current) =>
        current ? { ...current, vault: { ...current.vault, repoUrl: null } } : current,
      );
      setDisconnectArmed(false);
      setNotice('Remote отключён. Коммиты остались локально.');
    } catch (err) {
      setError(describeError(err));
    }
  }

  const serverName = info?.vault.name ?? vault.name;

  async function deleteVault() {
    if (deleteBusy || deleteConfirm.trim() !== serverName) return;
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

  return (
    <>
      <Modal
        ariaLabel={`Настройки ${TERMS.repositoryGenitive}`}
        onClose={onClose}
        className="vault-settings"
      >
        <div className="modal-head">
          <div>
            <h2>Настройки {TERMS.repositoryGenitive}</h2>
            <p>{name || vault.name}</p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Закрыть">
            <XIcon />
          </button>
        </div>

        {error && <div className="form-error settings-error">{error}</div>}
        {notice && <div className="settings-notice">{notice}</div>}

        {loading ? (
          <div className="settings-loading">
            <IconSpinner className="spin" /> Загружаю {TERMS.repositoryLower}…
          </div>
        ) : (
          <>
            <div className="settings-layout vault-settings-layout">
              <nav className="settings-nav" aria-label="Разделы настроек">
                {TABS.map((item) => (
                  <button
                    key={item.id}
                    className={tab === item.id ? 'active' : ''}
                    onClick={() => changeTab(item.id)}
                  >
                    {item.label}
                  </button>
                ))}
              </nav>

              {tab === 'general' && (
                <div className="settings-content">
                  <section className="settings-section">
                    <h3>{TERMS.repository}</h3>

                    <label className="field">
                      <span>Название {TERMS.repositoryGenitive}</span>
                      <input
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                        maxLength={120}
                      />
                    </label>

                    <label className="check">
                      <input
                        type="checkbox"
                        checked={notesOnlyDefault}
                        onChange={(event) => setNotesOnlyDefault(event.target.checked)}
                      />
                      <span>По умолчанию показывать только `.md`</span>
                    </label>
                  </section>
                </div>
              )}

              {tab === 'access' && (
                <div className="settings-content">
                  <section className="settings-section">
                    <h3>Доступ</h3>
                    <div className="settings-row">
                      <div>
                        <strong>
                          {info?.vault.workspaceKind === 'personal'
                            ? `Личное ${TERMS.spaceLower}`
                            : accessMode === 'workspace'
                              ? `Вся ${TERMS.organizationLower}`
                              : 'Только выбранные'}
                        </strong>
                        <p className="settings-hint">
                          {info?.vault.workspaceKind === 'personal'
                            ? `Доступ к личному ${TERMS.repositoryDative} есть только у владельца.`
                            : accessMode === 'workspace'
                              ? `${TERMS.repository} видят все участники ${TERMS.organizationGenitive} по своим ролям.`
                              : `Доступ получают участники отдела и приглашённые в ${TERMS.repositoryLower}.`}
                        </p>
                      </div>
                      {info?.vault.workspaceKind === 'organization' && (
                        <button
                          className="btn"
                          onClick={() => setAccessOpen(true)}
                          disabled={!info?.canManageAccess}
                          title={
                            info?.canManageAccess
                              ? 'Настроить доступ'
                              : `Нужны права администратора ${TERMS.repositoryGenitive}`
                          }
                        >
                          Настроить доступ
                        </button>
                      )}
                    </div>
                  </section>
                </div>
              )}

              {tab === 'git' && (
                <div className="settings-content">
                  <section className="settings-section">
                    <h3>Git</h3>

                    <div className="settings-row">
                      <div>
                        <strong>Remote</strong>
                        <p className="settings-hint settings-mono">
                          {info?.vault.repoUrl ?? 'локальный, без remote'}
                        </p>
                      </div>
                      {info?.vault.repoUrl ? (
                        <span className="settings-badge settings-provider">
                          <ProviderLogo provider={info?.vault.provider} size={18} />
                        </span>
                      ) : null}
                    </div>

                    <div className="settings-row">
                      <div>
                        <strong>Ветка</strong>
                        <p className="settings-hint">{info?.vault.defaultBranch ?? 'main'}</p>
                      </div>
                      <button
                        className="btn"
                        onClick={() => void syncNow()}
                        disabled={syncing}
                      >
                        {syncing && <IconSpinner className="spin" />}
                        {syncing ? 'Синхронизирую…' : 'Синхронизировать'}
                      </button>
                    </div>

                    {info?.vault.sshPublicKey && (
                      <>
                        <h3 className="settings-subhead">SSH-ключ</h3>
                        <p className="settings-hint">Отпечаток: {info.vault.sshFingerprint}</p>
                        <pre className="settings-key">{info.vault.sshPublicKey}</pre>
                        <button
                          className="btn"
                          onClick={() => {
                            void navigator.clipboard.writeText(info.vault.sshPublicKey ?? '');
                            setCopied(true);
                            window.setTimeout(() => setCopied(false), 1500);
                          }}
                        >
                          {copied ? 'Скопировано' : 'Скопировать ключ'}
                        </button>
                      </>
                    )}
                  </section>
                </div>
              )}

              {tab === 'site' && (
                <SiteSettingsPanel vault={vault} onClose={onClose} onChanged={onSiteChanged} />
              )}

              {tab === 'danger' && (
                <div className="settings-content">
                  <section className="settings-section">
                    <h3>Опасная зона</h3>

                    {info?.vault.repoUrl && (
                      <div className="danger-row">
                        <div>
                          <strong>Отключить remote</strong>
                          <p className="settings-hint">
                            Коммиты останутся локально, push перестанет работать.
                          </p>
                        </div>
                        <button
                          className="btn danger-ghost"
                          onClick={() => void disconnectRemote()}
                        >
                          {disconnectArmed ? 'Подтвердить' : 'Отключить'}
                        </button>
                      </div>
                    )}

                    <div className="danger-row">
                      <div>
                        <strong>Удалить {TERMS.repositoryLower}</strong>
                        <p className="settings-hint">
                          База и рабочая копия удаляются. Введите имя «{serverName}» для
                          подтверждения.
                        </p>
                      </div>
                    </div>
                    <div className="delete-row">
                      <input
                        value={deleteConfirm}
                        onChange={(event) => setDeleteConfirm(event.target.value)}
                        placeholder={serverName}
                      />
                      <button
                        className="btn danger"
                        onClick={() => void deleteVault()}
                        disabled={deleteBusy || deleteConfirm.trim() !== serverName}
                      >
                        {deleteBusy && <IconSpinner className="spin" />}
                        Удалить {TERMS.repositoryLower}
                      </button>
                    </div>
                  </section>
                </div>
              )}
            </div>

            {tab !== 'site' && (
              <div className="settings-actions">
                <button className="btn" onClick={onClose} disabled={saving}>
                  Закрыть
                </button>
                {(tab === 'general' || tab === 'git') && (
                  <button
                    className="btn primary"
                    onClick={() => void save()}
                    disabled={saving || loading || syncing}
                  >
                    {saving && <IconSpinner className="spin" />}
                    Сохранить
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </Modal>
      {accessOpen && (
        <VaultAccessDialog
          vaultId={vault.id}
          onClose={() => setAccessOpen(false)}
          onSaved={setAccessMode}
        />
      )}
    </>
  );
}
