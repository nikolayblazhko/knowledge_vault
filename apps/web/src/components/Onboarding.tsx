import { CheckIcon } from '../icons';
import type { User, Vault, Workspace } from '../types';
import { ConnectForm } from './ConnectForm';
import { TERMS } from '../i18n';

type Props = {
  user: User;
  onLogout: () => void;
  onConnected: (vault: Vault) => void;
  workspaces?: Workspace[];
  workspaceId?: string;
  onSwitchWorkspace?: (workspaceId: string) => void;
};

export function Onboarding({
  user,
  onLogout,
  onConnected,
  workspaces = [],
  workspaceId,
  onSwitchWorkspace,
}: Props) {
  return (
    <div className="onboard-screen">
      <header className="onboard-top">
        <div className="brand">
          <span className="brand-mark">V</span>
          <span className="brand-name">Vault</span>
        </div>
        <span className="grow" />
        {workspaces.length > 1 && onSwitchWorkspace && (
          <select
            className="workspace-select"
            value={workspaceId}
            onChange={(event) => onSwitchWorkspace(event.target.value)}
            aria-label={`${TERMS.organization} или личное ${TERMS.spaceLower}`}
          >
            {workspaces.map((workspace) => (
              <option key={workspace.id} value={workspace.id}>
                {workspace.kind === 'organization' ? workspace.name : `Личное ${TERMS.spaceLower}`}
              </option>
            ))}
          </select>
        )}
        <span className="onboard-user">{user.name}</span>
        <button className="btn ghost" onClick={onLogout}>
          Выйти
        </button>
      </header>

      <main className="onboard-main">
        <section className="onboard-copy">
          <span className="eyebrow">knowledge base · git</span>
          <h1>
            База знаний,
            <br />
            которая живёт в git
          </h1>
          <p className="onboard-lead">
            Заметки — обычные markdown-файлы в вашем {TERMS.repositoryPlural}. Каждое сохранение становится
            коммитом, поэтому история, откат и бэкап уже есть.
          </p>

          <ul className="features">
            <li>
              <CheckIcon />
              <span>
                <b>Ваши файлы.</b> Vault открывается в Obsidian, VS Code и любом git-клиенте.
              </span>
            </li>
            <li>
              <CheckIcon />
              <span>
                <b>Простое подключение.</b> Вставьте ссылку — публичный {TERMS.repositoryLower} подключится
                без токена.
              </span>
            </li>
            <li>
              <CheckIcon />
              <span>
                <b>История как аудит.</b> Видно, кто и когда изменил заметку, и что именно.
              </span>
            </li>
          </ul>
        </section>

        <section className="onboard-card">
          <ConnectForm workspaceId={workspaceId} onConnected={onConnected} />
        </section>
      </main>
    </div>
  );
}
