import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { BuildingIcon, GearIcon, LogOutIcon, PanelIcon, SearchIcon } from '../icons';
import { TERMS } from '../i18n';
import { AvatarContent } from './AvatarContent';

type Props = {
  displayName: string;
  email: string;
  userId: string;
  avatarUpdatedAt: string | null;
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
  userId,
  avatarUpdatedAt,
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
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
  }, [menuOpen]);

  function handleMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const items = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
    );
    if (items.length === 0) return;
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      items[(index + 1) % items.length].focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      items[(index - 1 + items.length) % items.length].focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      items[0].focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      items[items.length - 1].focus();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      onCloseMenu();
    }
  }

  return (
    <header className="topbar">
      <div className="topbar-left">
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
          <PanelIcon />
        </button>

        <div className="context-slot">
          {context}
          <span
            className={`sync-indicator ${syncTone}`}
            title={syncLabel}
            aria-label={syncLabel}
          >
            <span />
          </span>
        </div>
      </div>

      {search}

      <button
        type="button"
        className="icon-btn mobile-search-btn"
        aria-label="Поиск по базе"
        title="Поиск (Ctrl+K)"
        onClick={() =>
          window.dispatchEvent(new CustomEvent('vault:search', { detail: 'palette' }))
        }
      >
        <SearchIcon />
      </button>

      <div className="user-menu">
        <button
          className="account-trigger"
          onClick={onToggleMenu}
          title={email}
          aria-label={`Аккаунт: ${displayName}`}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
        >
          <span className="avatar">
            <AvatarContent person={{ id: userId, name: displayName, avatarUpdatedAt }} />
          </span>
          <span className="account-text">
            <span className="account-name">{displayName}</span>
            <span className="account-email">{email}</span>
          </span>
        </button>
        {menuOpen && (
          <>
            <div className="menu-backdrop" onClick={onCloseMenu} />
            <div className="menu" role="menu" aria-label="Аккаунт" ref={menuRef} onKeyDown={handleMenuKeyDown}>
              <div className="menu-user">
                <span className="menu-avatar">
                  <AvatarContent person={{ id: userId, name: displayName, avatarUpdatedAt }} />
                </span>
                <span className="menu-user-text">
                  <b>{displayName}</b>
                  <span>{email}</span>
                  {isSystemAdmin && <em className="role-badge">Администратор</em>}
                </span>
              </div>
              <div className="menu-sep" role="separator" />
              <button className="menu-item" role="menuitem" onClick={onSettings}>
                <GearIcon /> Настройки профиля
              </button>
              <button className="menu-item" role="menuitem" onClick={onOrganizations}>
                <BuildingIcon /> {TERMS.spacePlural} и {TERMS.organizationGenitive}
              </button>
              {isSystemAdmin && (
                <button className="menu-item menu-admin" role="menuitem" onClick={onSystemAdmin}>
                  <GearIcon /> Администрирование системы
                </button>
              )}
              <div className="menu-sep" role="separator" />
              <button className="menu-item menu-danger" role="menuitem" onClick={onLogout}>
                <LogOutIcon /> Выйти
              </button>
            </div>
          </>
        )}
      </div>
    </header>
  );
}
