import { useCallback, useEffect, useState } from 'react';
import { api, describeError } from '../api';
import type { VaultAccessSummary } from '../types';
import { IconSpinner, PlusIcon } from '../icons';
import { VaultAccessDialog } from './VaultAccessDialog';
import { pluralRu } from '../utils';
import { TERMS } from '../i18n';

type Props = {
  workspaceId: string;
  onConnectVault: () => void;
};

export function AccessPoliciesPanel({ workspaceId, onConnectVault }: Props) {
  const [vaults, setVaults] = useState<VaultAccessSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [accessVaultId, setAccessVaultId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await api.workspaceVaultAccess(workspaceId);
      setVaults(response.vaults);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setLoading(false);
    }
  }, [workspaceId]);

  useEffect(() => {
    void load();
  }, [load]);

  const restricted = vaults.filter((vault) => vault.accessMode === 'restricted').length;

  return (
    <section className="access-policies">
      {error && <div className="form-error settings-error">{error}</div>}
      <div className="access-policy-stats">
        <div><strong>{vaults.length}</strong><span>{pluralRu(vaults.length, TERMS.repositoryLower, TERMS.repositoryGenitive, TERMS.repositoryPluralGenitive)}</span></div>
        <div><strong>{restricted}</strong><span>с ограниченным доступом</span></div>
        <div><strong>{vaults.reduce((sum, vault) => sum + vault.explicitMembers, 0)}</strong><span>индивидуальных доступов</span></div>
      </div>

      <div className="access-policy-head">
        <div><h3>Политики {TERMS.repositoryPluralGenitive}</h3><p>Кто видит каждый {TERMS.repositoryLower} {TERMS.organizationGenitive}.</p></div>
        <button className="btn" onClick={onConnectVault}><PlusIcon /> Новый {TERMS.repositoryLower}</button>
      </div>

      {loading ? (
        <div className="settings-loading"><IconSpinner className="spin" /> Загружаю политики…</div>
      ) : vaults.length === 0 ? (
        <div className="system-empty">
          <strong>{TERMS.repositoryPluralGenitiveCapital} пока нет</strong>
          <p>Создайте первый {TERMS.repositoryLower}, чтобы настроить доступ.</p>
          <button className="btn primary" onClick={onConnectVault}><PlusIcon /> Создать {TERMS.repositoryLower}</button>
        </div>
      ) : (
        <div className="access-policy-table">
          <div className="access-policy-row head"><span>{TERMS.repository}</span><span>Кто видит</span><span>Индивидуально</span><span></span></div>
          {vaults.map((vault) => (
            <div className="access-policy-row" key={vault.id}>
              <span className="access-policy-name"><span className="repo-icon">▤</span>{vault.name}</span>
              <span className={vault.accessMode === 'restricted' ? 'policy-pill restricted' : 'policy-pill'}>
                {vault.accessMode === 'restricted'
                  ? vault.departmentName
                    ? `♙ Отдел «${vault.departmentName}»`
                    : '♙ Только выбранные'
                  : `◉ Вся ${TERMS.organizationLower}`}
              </span>
              <span className="access-policy-count">
                {vault.explicitMembers > 0
                  ? `${vault.explicitMembers} ${pluralRu(vault.explicitMembers, 'человек', 'человека', 'человек')}`
                  : '—'}
              </span>
              <button className="btn" onClick={() => setAccessVaultId(vault.id)}>Настроить</button>
            </div>
          ))}
        </div>
      )}

      {accessVaultId && (
        <VaultAccessDialog
          vaultId={accessVaultId}
          onClose={() => setAccessVaultId(null)}
          onSaved={() => void load()}
        />
      )}
    </section>
  );
}
