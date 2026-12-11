import { useCallback, useEffect, useRef, useState } from 'react';
import { api, describeError } from '../api';
import type { AdminOverview, AdminUser, AdminWorkspace, BackupInfo, MailSettings } from '../types';
import {
  ArchiveIcon,
  BuildingIcon,
  ClockIcon,
  DatabaseIcon,
  HistoryIcon,
  IconSpinner,
  MailIcon,
  PagesIcon,
  PanelIcon,
  PlusIcon,
  RefreshIcon,
  ServerIcon,
  ShieldIcon,
  TrashIcon,
  UsersIcon,
  XIcon,
} from '../icons';
import { ConfirmDialog } from './ConfirmDialog';
import { AvatarContent } from './AvatarContent';
import { Modal } from './Modal';
import { SystemMailSettings } from './SystemMailSettings';
import { SystemBackupSettings } from './SystemBackupSettings';
import { SystemInstanceSettings } from './SystemInstanceSettings';
import { SystemAuditLog } from './SystemAuditLog';
import { SystemCreateUser } from './SystemCreateUser';
import { formatDateTime, initials, pluralRu } from '../utils';
import { TERMS } from '../i18n';

type Props = {
  currentUserId: string;
  onClose: () => void;
  onCreateOrganization: () => void;
  variant?: 'modal' | 'page';
};

type Tab = 'overview' | 'organizations' | 'users' | 'mail' | 'backup' | 'audit' | 'settings';

type VersionInfo = {
  version: string;
  commit: string;
  node: string;
};

const OVERVIEW_ORGANIZATIONS = 7;

function isMailConfigured(settings: MailSettings): boolean {
  return Boolean(settings.host.trim() && settings.fromAddress.trim());
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 Б';
  const units = ['Б', 'КБ', 'МБ', 'ГБ', 'ТБ'];
  const power = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** power;
  const text = power === 0 || value >= 10 ? String(Math.round(value)) : value.toFixed(1).replace('.', ',');
  return `${text} ${units[power]}`;
}

function latestBackup(backups: BackupInfo[]): BackupInfo | null {
  return [...backups].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0] ?? null;
}

export function SystemAdminDialog({ currentUserId, onClose, onCreateOrganization, variant = 'modal' }: Props) {
  const isPage = variant === 'page';
  const [tab, setTab] = useState<Tab>('overview');
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [organizations, setOrganizations] = useState<AdminWorkspace[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminWorkspace | null>(null);
  const [mailConfigured, setMailConfigured] = useState<boolean | null>(null);
  const [backups, setBackups] = useState<BackupInfo[] | null>(null);
  const [versionInfo, setVersionInfo] = useState<VersionInfo | null>(null);
  const [auxVersion, setAuxVersion] = useState(0);
  // Only the first load replaces the whole content with a spinner; refreshes
  // must keep the current tab mounted so forms keep their local state.
  const loadedRef = useRef(false);

  const load = useCallback(async () => {
    if (!loadedRef.current) setLoading(true);
    setError(null);
    try {
      const [nextOverview, nextOrganizations, nextUsers] = await Promise.all([
        api.adminOverview(),
        api.adminWorkspaces(),
        api.adminUsers(),
      ]);
      setOverview(nextOverview);
      setOrganizations(nextOrganizations.workspaces);
      setUsers(nextUsers.users);
      loadedRef.current = true;
    } catch (err) {
      setError(describeError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadAux = useCallback(async () => {
    if (!isPage) return;
    const [mailResult, backupResult, versionResult] = await Promise.allSettled([
      api.adminMail(),
      api.adminBackups(),
      api.version(),
    ]);
    if (mailResult.status === 'fulfilled') {
      setMailConfigured(isMailConfigured(mailResult.value.settings));
    }
    if (backupResult.status === 'fulfilled') {
      setBackups(backupResult.value.backups);
    }
    if (versionResult.status === 'fulfilled') {
      setVersionInfo(versionResult.value);
    }
  }, [isPage]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    void loadAux();
  }, [loadAux, auxVersion]);

  const refreshAux = useCallback(() => {
    setAuxVersion((value) => value + 1);
  }, []);

  async function toggleAdmin(user: AdminUser) {
    setError(null);
    try {
      await api.setSystemAdmin(user.id, !user.isSystemAdmin);
      await load();
    } catch (err) {
      setError(describeError(err));
    }
  }

  async function deleteOrganization(workspace: AdminWorkspace) {
    setError(null);
    await api.adminDeleteWorkspace(workspace.id);
    await load();
  }

  const organizationsList = (
    <div className="system-list">
      {organizations.length === 0 ? (
        <div className="system-empty">
          <strong>{TERMS.organizationPluralGenitive} пока нет</strong>
          <p>Создайте первую {TERMS.organizationAccusative} и настройте её {TERMS.spaceLower}.</p>
          <button className="btn primary" onClick={onCreateOrganization}>
            <PlusIcon /> Создать {TERMS.organizationAccusative}
          </button>
        </div>
      ) : (
        organizations.map((workspace) => (
          <div className="system-row" key={workspace.id}>
            <span className="org-list-icon">▦</span>
            <span className="system-row-main">
              <strong>{workspace.name}</strong>
              <small>
                владелец: {workspace.ownerName ?? '—'} · {workspace.members}{' '}
                {pluralRu(workspace.members, 'участник', 'участника', 'участников')} ·{' '}
                {workspace.vaults}{' '}
                {pluralRu(workspace.vaults, TERMS.repositoryLower, TERMS.repositoryGenitive, TERMS.repositoryPluralGenitive)}
                {' · '}создана {formatDateTime(workspace.createdAt)}
              </small>
            </span>
            <button
              className="btn danger"
              onClick={() => setDeleteTarget(workspace)}
            >
              Удалить
            </button>
          </div>
        ))
      )}
    </div>
  );

  const usersList = (
    <div className="system-list">
      {users.map((user) => (
        <div className="system-row" key={user.id}>
          <span className="member-avatar">
            <AvatarContent person={user} />
          </span>
          <span className="system-row-main">
            <strong>
              {user.name}{user.id === currentUserId ? ' · вы' : ''}
              {user.isSystemAdmin && <em className="system-chip">Администратор</em>}
            </strong>
            <small>
              {user.email} · {user.workspaces}{' '}
              {pluralRu(user.workspaces, TERMS.spaceLower, TERMS.spaceGenitive, TERMS.spacePluralGenitive)}
              {' · '}с {formatDateTime(user.createdAt)}
            </small>
          </span>
          <button className="btn" onClick={() => void toggleAdmin(user)}>
            {user.isSystemAdmin ? 'Снять администратора' : 'Назначить администратором'}
          </button>
        </div>
      ))}
    </div>
  );

  const usersTab = (
    <>
      <SystemCreateUser onCreated={() => void load()} />
      {usersList}
    </>
  );

  const confirmDialog = deleteTarget ? (
    <ConfirmDialog
      title={`Удалить ${TERMS.organizationAccusative}?`}
      message={`${TERMS.organization} «${deleteTarget.name}» будет удалена вместе со всеми ${TERMS.repositoryPluralInstrumental} и участниками. Это действие необратимо.`}
      confirmLabel={`Удалить ${TERMS.organizationAccusative}`}
      danger
      confirmationText={deleteTarget.name}
      onClose={() => setDeleteTarget(null)}
      onConfirm={() => deleteOrganization(deleteTarget)}
    />
  ) : null;

  const modalBody = (
    <>
      <div className="modal-head">
        <div>
          <h2>Администрирование системы</h2>
          <p>Все {TERMS.organizationGenitive} и пользователи инсталляции</p>
        </div>
        <button className="icon-btn" onClick={onClose} aria-label="Закрыть"><XIcon /></button>
      </div>

      <div className="system-admin-actions">
        <button className="btn" onClick={() => void load()} disabled={loading}>Обновить</button>
      </div>

      <div className="system-tabs">
        <button className={tab === 'overview' ? 'active' : ''} onClick={() => setTab('overview')}>Обзор</button>
        <button className={tab === 'organizations' ? 'active' : ''} onClick={() => setTab('organizations')}>
          {TERMS.organizationPlural} <span>{organizations.length}</span>
        </button>
        <button className={tab === 'users' ? 'active' : ''} onClick={() => setTab('users')}>
          Пользователи <span>{users.length}</span>
        </button>
        <button className={tab === 'mail' ? 'active' : ''} onClick={() => setTab('mail')}>
          Почта
        </button>
        <button className={tab === 'backup' ? 'active' : ''} onClick={() => setTab('backup')}>
          Резервные копии
        </button>
        <button className={tab === 'audit' ? 'active' : ''} onClick={() => setTab('audit')}>
          Аудит
        </button>
      </div>

      {error && <div className="form-error settings-error">{error}</div>}
      {loading ? (
        <div className="settings-loading"><IconSpinner className="spin" /> Загружаю…</div>
      ) : tab === 'overview' && overview ? (
        <div className="system-overview">
          <button className="system-stat system-stat-link" onClick={() => setTab('organizations')}>
            <strong>{overview.organizations}</strong>
            <span>{pluralRu(overview.organizations, TERMS.organizationLower, TERMS.organizationGenitive, TERMS.organizationPluralGenitive)}</span>
          </button>
          <button className="system-stat system-stat-link" onClick={() => setTab('users')}>
            <strong>{overview.users}</strong>
            <span>{pluralRu(overview.users, 'пользователь', 'пользователя', 'пользователей')}</span>
          </button>
          <div className="system-stat">
            <strong>{overview.vaults}</strong>
            <span>{pluralRu(overview.vaults, TERMS.repositoryLower, TERMS.repositoryGenitive, TERMS.repositoryPluralGenitive)}</span>
          </div>
          <div className="system-stat">
            <strong>{overview.notes}</strong>
            <span>{pluralRu(overview.notes, 'страница', 'страницы', 'страниц')}</span>
          </div>
          <div className="system-stat">
            <strong>{overview.personal}</strong>
            <span>{pluralRu(overview.personal, `личное ${TERMS.spaceLower}`, `личных ${TERMS.spaceGenitive}`, `личных ${TERMS.spacePluralGenitive}`)}</span>
          </div>
        </div>
      ) : tab === 'organizations' ? (
        organizationsList
      ) : tab === 'mail' ? (
        <SystemMailSettings />
      ) : tab === 'backup' ? (
        <SystemBackupSettings />
      ) : tab === 'audit' ? (
        <SystemAuditLog />
      ) : (
        usersTab
      )}

      {confirmDialog}
    </>
  );

  if (!isPage) {
    return (
      <Modal ariaLabel="Администрирование системы" onClose={onClose} className="system-admin">
        {modalBody}
      </Modal>
    );
  }

  const organizationCount = overview?.organizations ?? organizations.length;
  const userCount = overview?.users ?? users.length;
  const backupCount = backups?.length ?? null;
  const backupSize = backups?.reduce((sum, item) => sum + item.size, 0) ?? 0;
  const lastBackup = backups ? latestBackup(backups) : null;
  const shownOrganizations = organizations.slice(0, OVERVIEW_ORGANIZATIONS);
  const hiddenOrganizations = organizations.length - shownOrganizations.length;
  const attention = (mailConfigured === false ? 1 : 0) + (error ? 1 : 0);
  const healthLabel = error ? 'Есть ошибка' : loading ? 'Проверяю…' : 'Система в норме';
  const serviceState = error ? 'err' : loading ? 'wait' : 'ok';
  const serviceLabel = error ? 'ошибка' : loading ? 'проверка' : 'ок';
  const mailLabel = mailConfigured === null ? 'нет данных' : mailConfigured ? 'ок' : 'настроить';
  const mailTone = mailConfigured === null ? 'muted' : mailConfigured ? 'ok' : 'warn';

  const railButton = (value: Tab) => (tab === value ? 'admin-rail-btn active' : 'admin-rail-btn');

  const pageOverview = overview ? (
    <>
      <div className="admin-metrics" aria-label="Сводка">
        <button className="admin-metric accent admin-metric-link" onClick={() => setTab('organizations')}>
          <span className="admin-metric-top">
            <BuildingIcon />
            <span className="admin-metric-arrow" aria-hidden="true">↗</span>
          </span>
          <strong>{overview.organizations}</strong>
          <span className="admin-metric-label">
            {pluralRu(overview.organizations, TERMS.organizationLower, TERMS.organizationGenitive, TERMS.organizationPluralGenitive)}
          </span>
        </button>
        <button className="admin-metric admin-metric-link" onClick={() => setTab('users')}>
          <span className="admin-metric-top">
            <UsersIcon />
            <span className="admin-metric-arrow" aria-hidden="true">↗</span>
          </span>
          <strong>{overview.users}</strong>
          <span className="admin-metric-label">
            {pluralRu(overview.users, 'пользователь', 'пользователя', 'пользователей')}
          </span>
        </button>
        <div className="admin-metric">
          <span className="admin-metric-top"><ServerIcon /></span>
          <strong>{overview.vaults}</strong>
          <span className="admin-metric-label">
            {pluralRu(overview.vaults, TERMS.repositoryLower, TERMS.repositoryGenitive, TERMS.repositoryPluralGenitive)}
          </span>
        </div>
        <div className="admin-metric">
          <span className="admin-metric-top"><PagesIcon /></span>
          <strong>{overview.notes}</strong>
          <span className="admin-metric-label">
            {pluralRu(overview.notes, 'страница', 'страницы', 'страниц')}
          </span>
        </div>
        <div className="admin-metric">
          <span className="admin-metric-top"><ShieldIcon /></span>
          <strong>{overview.personal}</strong>
          <span className="admin-metric-label">
            {pluralRu(overview.personal, `личное ${TERMS.spaceLower}`, `личных ${TERMS.spaceGenitive}`, `личных ${TERMS.spacePluralGenitive}`)}
          </span>
        </div>
      </div>

      <div className="admin-overview-grid">
        <section className="admin-panel">
          <div className="admin-panel-head">
            <h2>{TERMS.organizationPlural}</h2>
            <button className="admin-text-link" onClick={() => setTab('organizations')} aria-label="Показать список организаций">
              Все
            </button>
          </div>
          {organizations.length === 0 ? (
            <div className="admin-empty">
              <strong>{TERMS.organizationPluralGenitive} пока нет</strong>
              <p>Создайте первую {TERMS.organizationAccusative} и настройте её {TERMS.spaceLower}.</p>
              <button className="btn primary" onClick={onCreateOrganization}>
                <PlusIcon /> Создать {TERMS.organizationAccusative}
              </button>
            </div>
          ) : (
            <>
              <div className="admin-table-wrap">
                <table className="admin-org-table">
                  <thead>
                    <tr>
                      <th>{TERMS.organization}</th>
                      <th>Владелец</th>
                      <th>Люди</th>
                      <th>{TERMS.repositoryPluralCapital}</th>
                      <th>Создана</th>
                      <th><span className="sr-only">Действия</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {shownOrganizations.map((workspace) => (
                      <tr key={workspace.id}>
                        <td>
                          <div className="admin-org-cell">
                            <span className="admin-org-mark">{initials(workspace.name)}</span>
                            <span className="admin-org-text">
                              <strong>{workspace.name}</strong>
                              <small className="id-chip" title={workspace.id}>{workspace.id.slice(0, 8)}</small>
                            </span>
                          </div>
                        </td>
                        <td>
                          <span className="admin-org-text">
                            <strong>{workspace.ownerName ?? '—'}</strong>
                            {workspace.ownerEmail && <small>{workspace.ownerEmail}</small>}
                          </span>
                        </td>
                        <td><span className="admin-num">{workspace.members}</span></td>
                        <td><span className="admin-num">{workspace.vaults}</span></td>
                        <td><span className="admin-date">{formatDateTime(workspace.createdAt).split(',')[0] || '—'}</span></td>
                        <td className="admin-row-action">
                          <button
                            className="admin-delete"
                            onClick={() => setDeleteTarget(workspace)}
                            aria-label={`Удалить ${workspace.name}`}
                            title={`Удалить ${workspace.name}`}
                          >
                            <TrashIcon />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="admin-table-foot">
                <span>Показано {shownOrganizations.length} из {organizations.length}</span>
                {hiddenOrganizations > 0 && (
                  <button className="admin-text-link" onClick={() => setTab('organizations')}>
                    Ещё {hiddenOrganizations}
                  </button>
                )}
              </div>
            </>
          )}
        </section>

        <div className="admin-stack">
          <section className="admin-panel">
            <div className="admin-panel-head">
              <h2>Инфраструктура</h2>
              {attention > 0 ? (
                <span className="admin-attention">
                  <span className="admin-dot warn" /> {attention}{' '}
                  {pluralRu(attention, 'внимание', 'внимания', 'вниманий')}
                </span>
              ) : null}
            </div>
            <div className="admin-infra-list">
              <div className="admin-infra-row">
                <span className="admin-infra-icon"><DatabaseIcon /></span>
                <span className="admin-infra-text">
                  <strong>PostgreSQL</strong>
                  <small>Основная база</small>
                </span>
                <span className={`admin-infra-state ${serviceState}`}>
                  <span className={`admin-dot ${serviceState === 'ok' ? '' : serviceState}`} /> {serviceLabel}
                </span>
              </div>
              <div className="admin-infra-row">
                <span className="admin-infra-icon"><ServerIcon /></span>
                <span className="admin-infra-text">
                  <strong>API</strong>
                  <small>Fastify</small>
                </span>
                <span className={`admin-infra-state ${serviceState}`}>
                  <span className={`admin-dot ${serviceState === 'ok' ? '' : serviceState}`} /> {serviceLabel}
                </span>
              </div>
              <div className="admin-infra-row">
                <span className={`admin-infra-icon${mailTone === 'warn' ? ' warn' : ''}`}><MailIcon /></span>
                <span className="admin-infra-text">
                  <strong>Почта</strong>
                  <small>{mailConfigured === null ? 'SMTP · нет данных' : mailConfigured ? 'SMTP настроен' : 'SMTP не настроен'}</small>
                </span>
                {mailConfigured === false ? (
                  <button className="admin-infra-link" onClick={() => setTab('mail')}>настроить</button>
                ) : (
                  <span className={`admin-infra-state ${mailTone}`}>
                    {mailTone === 'ok' && <span className="admin-dot" />} {mailLabel}
                  </span>
                )}
              </div>
            </div>
          </section>

          <section className="admin-panel">
            <div className="admin-panel-head">
              <h2>Резервные копии</h2>
              <button className="admin-text-link" onClick={() => setTab('backup')} aria-label="Показать список копий">
                Все
              </button>
            </div>
            <div className="admin-backup-body">
              <div className="admin-backup-line">
                <strong>{backupCount === null ? '—' : backupCount}</strong>
                <span>
                  {backupCount === null
                    ? 'нет данных'
                    : `${pluralRu(backupCount, 'копия', 'копии', 'копий')}${backupCount > 0 ? ` · ${formatBytes(backupSize)}` : ''}`}
                </span>
              </div>
              <div className="admin-backup-note">
                <ClockIcon />
                {lastBackup
                  ? `Последняя ${formatDateTime(lastBackup.createdAt)}`
                  : backups === null
                    ? 'Сводка недоступна'
                    : 'Копий пока нет'}
              </div>
              <button className="btn admin-backup-btn" onClick={() => setTab('backup')}>
                <ArchiveIcon /> Открыть копии
              </button>
            </div>
          </section>
        </div>
      </div>
    </>
  ) : (
    <div className="admin-empty">
      <strong>Обзор недоступен</strong>
      <p>Не удалось загрузить данные инсталляции.</p>
    </div>
  );

  const pageContent = loading ? (
    <div className="settings-loading"><IconSpinner className="spin" /> Загружаю…</div>
  ) : tab === 'overview' ? (
    pageOverview
  ) : tab === 'organizations' ? (
    <section className="admin-section">
      <div className="admin-section-head">
        <h2>{TERMS.organizationPlural}</h2>
        <span className="admin-count">{organizations.length}</span>
      </div>
      {organizationsList}
    </section>
  ) : tab === 'users' ? (
    <section className="admin-section">
      <div className="admin-section-head">
        <h2>Пользователи</h2>
        <span className="admin-count">{users.length}</span>
      </div>
      {usersTab}
    </section>
  ) : tab === 'mail' ? (
    <div className="admin-service">
      <SystemMailSettings onChanged={refreshAux} />
    </div>
  ) : tab === 'backup' ? (
    <div className="admin-service">
      <SystemBackupSettings onChanged={refreshAux} />
    </div>
  ) : tab === 'audit' ? (
    <div className="admin-service">
      <SystemAuditLog />
    </div>
  ) : (
    <SystemInstanceSettings />
  );

  return (
    <section className="admin-page">
      <header className="admin-hero">
        <div className="admin-hero-main">
          <button className="admin-back" onClick={onClose}>← Назад</button>
          <div className="admin-eyebrow">
            <span className="admin-dot" />
            Версия системы{versionInfo ? ` · ${versionInfo.version}` : ''}
          </div>
          <h1>Администрирование системы</h1>
          <p>Организации, доступ и сервисы вашего Vault.</p>
        </div>
        <div className="admin-hero-tools">
          <span className={`admin-health${error ? ' warn' : ''}`}>
            <span className={`admin-dot ${error ? 'warn' : ''}`} />
            {healthLabel}
          </span>
          <button className="btn" onClick={() => { void load(); refreshAux(); }} disabled={loading}>
            <RefreshIcon /> Обновить
          </button>
        </div>
      </header>

      <div className="admin-shell">
        <aside className="admin-rail">
          <div className="admin-rail-label">Обзор</div>
          <button className={railButton('overview')} onClick={() => setTab('overview')} aria-current={tab === 'overview' ? 'page' : undefined}>
            <PanelIcon /> <span>Обзор</span>
          </button>
          <button className={railButton('organizations')} onClick={() => setTab('organizations')} aria-current={tab === 'organizations' ? 'page' : undefined}>
            <BuildingIcon /> <span>{TERMS.organizationPlural}</span>
            <span className="admin-rail-meta">{organizationCount}</span>
          </button>
          <button className={railButton('users')} onClick={() => setTab('users')} aria-current={tab === 'users' ? 'page' : undefined}>
            <UsersIcon /> <span>Пользователи</span>
            <span className="admin-rail-meta">{userCount}</span>
          </button>

          <div className="admin-rail-label">Сервисы</div>
          <button className={railButton('mail')} onClick={() => setTab('mail')} aria-current={tab === 'mail' ? 'page' : undefined}>
            <MailIcon /> <span>Почта</span>
            {mailConfigured === false && <span className="admin-rail-status" title="Почта не настроена" />}
          </button>
          <button className={railButton('backup')} onClick={() => setTab('backup')} aria-current={tab === 'backup' ? 'page' : undefined}>
            <ArchiveIcon /> <span>Резервные копии</span>
            {backupCount !== null && <span className="admin-rail-meta">{backupCount}</span>}
          </button>
          <button className={railButton('audit')} onClick={() => setTab('audit')} aria-current={tab === 'audit' ? 'page' : undefined}>
            <HistoryIcon /> <span>Аудит</span>
          </button>

          <div className="admin-rail-label">Версия системы</div>
          <button className={railButton('settings')} onClick={() => setTab('settings')} aria-current={tab === 'settings' ? 'page' : undefined}>
            <ShieldIcon /> <span>Безопасность</span>
          </button>

          <div className="admin-rail-foot">
            {versionInfo && <span className="admin-rail-tag">v{versionInfo.version}</span>}
            <small>PostgreSQL{versionInfo ? ` · Node ${versionInfo.node}` : ''}</small>
          </div>
        </aside>

        <div className="admin-content">
          {error && <div className="form-error settings-error">{error}</div>}
          {pageContent}
        </div>
      </div>

      {confirmDialog}
    </section>
  );
}
