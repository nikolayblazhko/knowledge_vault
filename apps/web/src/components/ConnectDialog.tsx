import { Modal } from './Modal';
import { useEffect } from 'react';
import { ConnectForm } from './ConnectForm';
import { XIcon } from '../icons';
import type { Vault } from '../types';
import { TERMS } from '../i18n';

type Props = {
  onClose: () => void;
  onConnected: (vault: Vault) => void;
  workspaceId?: string;
};

export function ConnectDialog({ onClose, onConnected, workspaceId }: Props) {
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);

  return (
    <Modal ariaLabel={`Подключить ${TERMS.repositoryLower}`} onClose={onClose}>
        <div className="modal-head">
          <div>
            <h2>Подключить {TERMS.repositoryLower}</h2>
            <p>Вставьте ссылку — остальное сделаем сами</p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Закрыть">
            <XIcon />
          </button>
        </div>
        <ConnectForm
          workspaceId={workspaceId}
          onConnected={(vault) => {
            onConnected(vault);
            onClose();
          }}
        />
    </Modal>
  );
}
