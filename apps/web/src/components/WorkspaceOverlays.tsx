import type { User, UserSettings, Vault, VaultSettings } from '../types';
import { SettingsDialog } from './SettingsDialog';
import { VaultSettingsDialog } from './VaultSettingsDialog';
import { HistoryPanel } from './HistoryPanel';
import { Toast } from './Toast';

type Props = {
  historyOpen: boolean;
  vaultId: string;
  historyPath: string | null;
  onCloseHistory: () => void;
  onRestored: (path: string) => void;

  settingsOpen: boolean;
  user: User;
  onCloseSettings: () => void;
  onPreviewSettings: (settings: UserSettings) => void;
  onSettingsSaved: (settings: UserSettings, name: string) => void;
  onUserChanged: (user: User) => void;

  vaultSettingsOpen: boolean;
  vault: Vault | null;
  onCloseVaultSettings: () => void;
  onVaultRenamed: (name: string) => void;
  onVaultSettingsSaved: (settings: VaultSettings) => void;
  onVaultDeleted: () => void;
  onRemoteDisconnected: () => void;
  onSync: () => Promise<void>;
  onOpenPublish: () => void;

  focusMode: boolean;
  onExitFocus: () => void;

  toast: string | null;
  toastsEnabled: boolean;
  onCloseToast: () => void;
};

export function WorkspaceOverlays({
  historyOpen,
  vaultId,
  historyPath,
  onCloseHistory,
  onRestored,
  settingsOpen,
  user,
  onCloseSettings,
  onPreviewSettings,
  onSettingsSaved,
  onUserChanged,
  vaultSettingsOpen,
  vault,
  onCloseVaultSettings,
  onVaultRenamed,
  onVaultSettingsSaved,
  onVaultDeleted,
  onRemoteDisconnected,
  onSync,
  onOpenPublish,
  focusMode,
  onExitFocus,
  toast,
  toastsEnabled,
  onCloseToast,
}: Props) {
  return (
    <>
      {historyOpen && (
        <HistoryPanel
          vaultId={vaultId}
          notePath={historyPath}
          onClose={onCloseHistory}
          onRestored={onRestored}
        />
      )}
      {settingsOpen && (
        <SettingsDialog
          user={user}
          onClose={onCloseSettings}
          onPreview={onPreviewSettings}
          onSaved={onSettingsSaved}
          onUserChanged={onUserChanged}
        />
      )}
      {vaultSettingsOpen && vault && (
        <VaultSettingsDialog
          vault={vault}
          onClose={onCloseVaultSettings}
          onVaultRenamed={onVaultRenamed}
          onVaultSettingsSaved={onVaultSettingsSaved}
          onVaultDeleted={onVaultDeleted}
          onRemoteDisconnected={onRemoteDisconnected}
          onSync={onSync}
          onOpenPublish={onOpenPublish}
        />
      )}
      {focusMode && (
        <button className="focus-exit" onClick={onExitFocus}>
          Выйти из фокуса <kbd>Esc</kbd>
        </button>
      )}
      {toast && toastsEnabled && <Toast message={toast} onClose={onCloseToast} />}
    </>
  );
}
