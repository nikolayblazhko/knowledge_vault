import { useEffect, useRef, useState } from 'react';
import type { Vault, Workspace } from '../types';
import { ChevronIcon, PlusIcon } from '../icons';
import { TERMS } from '../i18n';

type Props = {
  workspaces: Workspace[];
  workspaceId: string;
  currentWorkspace: Workspace | null;
  vaults: Vault[];
  vaultId: string;
  branch: string;
  ahead: number;
  behind: number;
  onSwitchWorkspace: (workspaceId: string) => void;
  onSwitchVault: (vaultId: string) => void;
  onCreateOrganization?: () => void;
  onOrganizations: () => void;
  onAdmin: () => void;
  onConnect: () => void;
  onSync: () => void;
  onHistory: () => void;
  syncing: boolean;
};

export function ContextSwitcher({
  workspaces,
  workspaceId,
  currentWorkspace,
  vaults,
  vaultId,
  branch,
  ahead,
  behind,
  onSwitchWorkspace,
  onSwitchVault,
  onCreateOrganization,
  onOrganizations,
  onAdmin,
  onConnect,
  onSync,
  onHistory,
  syncing,
}: Props) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const canAdmin =
    currentWorkspace?.kind === 'organization' &&
    (currentWorkspace.role === 'owner' || currentWorkspace.role === 'admin');
  const workspaceName =
    currentWorkspace?.kind === 'organization'
      ? currentWorkspace.name
      : `Личное ${TERMS.spaceLower}`;
  const activeVault = vaults.find((vault) => vault.id === vaultId) ?? vaults[0] ?? null;

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', key);
    };
  }, [open]);

  return (
    <div className="context-switcher" ref={ref}>
      <button
        className={open ? 'context-trigger open' : 'context-trigger'}
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={`${TERMS.space} и ${TERMS.repositoryLower}`}
      >
        <span className="context-avatar">
          {currentWorkspace?.kind === 'organization'
            ? currentWorkspace.name.slice(0, 1).toUpperCase()
            : '◇'}
        </span>
        <span className="context-labels">
          <b>{workspaceName}</b>
          <small>{activeVault?.name ?? `Нет ${TERMS.repositoryGenitive}`}</small>
        </span>
        <ChevronIcon />
      </button>

      {open && (
        <div className="space-menu" role="menu" aria-label={`Переключение ${TERMS.spaceGenitive}`}>
          <div className="context-section-label">{TERMS.spacePlural}</div>
          <div className="context-scroll">
            {workspaces.map((workspace) => (
              <button
                className={workspace.id === workspaceId ? 'context-option active' : 'context-option'}
                key={workspace.id}
                role="menuitemradio"
                aria-checked={workspace.id === workspaceId}
                onClick={() => {
                  setOpen(false);
                  onSwitchWorkspace(workspace.id);
                }}
              >
                <span className="context-option-icon">
                  {workspace.kind === 'organization'
                    ? workspace.name.slice(0, 1).toUpperCase()
                    : '◇'}
                </span>
                <span className="context-option-text">
                  <b>{workspace.kind === 'organization' ? workspace.name : `Личное ${TERMS.spaceLower}`}</b>
                  <small>{workspace.kind === 'organization' ? TERMS.organizationLower : 'только вы'}</small>
                </span>
                {workspace.id === workspaceId && <span className="context-check">✓</span>}
              </button>
            ))}
          </div>

          <div className="context-section-label">{TERMS.repositoryPluralCapital}</div>
          <div className="context-scroll context-vaults">
            {vaults.length === 0 ? (
              <div className="context-empty">В {TERMS.spacePrepositional} нет {TERMS.repositoryPluralGenitive}</div>
            ) : (
              vaults.map((vault) => (
                <button
                  className={vault.id === vaultId ? 'context-option active' : 'context-option'}
                  key={vault.id}
                  role="menuitemradio"
                  aria-checked={vault.id === vaultId}
                  onClick={() => {
                    setOpen(false);
                    onSwitchVault(vault.id);
                  }}
                >
                  <span className="context-option-icon vault">▤</span>
                  <span className="context-option-text"><b>{vault.name}</b></span>
                  {vault.id === vaultId && <span className="context-check">✓</span>}
                </button>
              ))
            )}
          </div>

          <div className="context-footer">
            <span className="context-branch">⑂ {branch}{ahead ? ` ↑${ahead}` : ''}{behind ? ` ↓${behind}` : ''}</span>
            <button onClick={() => { setOpen(false); onConnect(); }}><PlusIcon /> {TERMS.repository}</button>
            <button onClick={() => { setOpen(false); onOrganizations(); }}>Все {TERMS.spaceGenitive}</button>
            <button onClick={() => { setOpen(false); onSync(); }} disabled={syncing}>
              {syncing ? '↻ Синхронизация…' : '↻ Синхронизировать'}
            </button>
            <button onClick={() => { setOpen(false); onHistory(); }}>◷ История</button>
            {canAdmin && (
              <button onClick={() => { setOpen(false); onAdmin(); }}>Администрирование</button>
            )}
            {onCreateOrganization && (
              <button onClick={() => { setOpen(false); onCreateOrganization(); }}>Создать {TERMS.organizationAccusative}</button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
