import type { ReactNode } from 'react';
import { GearIcon, LogOutIcon, MenuIcon } from '../icons';
import { initials } from '../utils';
import { TERMS } from '../i18n';

type Props = {
  displayName: string;
  email: string;
  isSystemAdmin: boolean;
  menuOpen: boolean;
  mobileOpen: boolean;
  syncTone: 'ok' | 'dirty' | 'syncing' | 'error';
  syncLabel: string;
  context: ReactNode;
  search: ReactNode;
  onToggleMenu: () => void;
  onCloseMenu: () => void;
  onToggleMobile: () => void;
  onHome: () => void;
  onSettings: () => void;
  onOrganizations: () => void;
  onSystemAdmin: () => void;
  onLogout: () => void;
};

export function WorkspaceTopbar({
  displayName,
  email,
  isSystemAdmin,
  menuOpen,
  mobileOpen,
  syncTone,
  syncLabel,
  context,
  search,
  onToggleMenu,
  onCloseMenu,
  onToggleMobile,
  onHome,
  onSettings,
  onOrganizations,
  onSystemAdmin,
  onLogout,
}: Props) {
  return (
    <header className="topbar">
      <button className="brand" onClick={onHome} aria-label="На главную" title="На главную">
        <span className="brand-mark">V</span>
        <span className="brand-name">Vault</span>
      </button>

      <button
        className="icon-btn mobile-nav-toggle"
        onClick={onToggleMobile}
        aria-label="Файлы"
        aria-expanded={mobileOpen}
      >
        <MenuIcon />
      </button>

      {context}

      <span
        className={`sync-indicator ${syncTone}`}
        title={syncLabel}
        aria-label={syncLabel}
      >
        <span />
      </span>

      {search}

      <div className="user-menu">
        <button className="avatar" onClick={onToggleMenu} title={email}>
          {initials(displayName)}
        </button>
        {menuOpen && (
          <>
            <div className="menu-backdrop" onClick={onCloseMenu} />
            <div className="menu">
              <div className="menu-user">
                <span className="menu-avatar">{initials(displayName)}</span>
                <span className="menu-user-text">
                  <b>{displayName}</b>
                  <span>{email}</span>
                  {isSystemAdmin && <em className="menu-role">Системный администратор</em>}
                </span>
              </div>
              <div className="menu-sep" />
              <button className="menu-item" onClick={onSettings}>
                <GearIcon /> Настройки профиля
              </button>
              <div className="menu-sep" />
              <button className="menu-item" onClick={onOrganizations}>
                <MenuIcon /> {TERMS.spacePlural} и {TERMS.organizationGenitive}
              </button>
              {isSystemAdmin && (
                <button className="menu-item menu-admin" onClick={onSystemAdmin}>
                  <GearIcon /> Администрирование системы
                </button>
              )}
              <div className="menu-sep" />
              <button className="menu-item menu-danger" onClick={onLogout}>
                <LogOutIcon /> Выйти
              </button>
            </div>
          </>
        )}
      </div>
    </header>
  );
}
