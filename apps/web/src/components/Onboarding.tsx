import { CheckIcon } from '../icons';
import type { User, Vault } from '../types';
import { ConnectForm } from './ConnectForm';

type Props = {
  user: User;
  onLogout: () => void;
  onConnected: (vault: Vault) => void;
};

export function Onboarding({ user, onLogout, onConnected }: Props) {
  return (
    <div className="onboard-screen">
      <header className="onboard-top">
        <div className="brand">
          <span className="brand-mark">V</span>
          <span className="brand-name">Vault</span>
        </div>
        <span className="grow" />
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
            Заметки — обычные markdown-файлы в вашем репозитории. Каждое сохранение становится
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
                <b>Простое подключение.</b> Вставьте ссылку — публичный репозиторий подключится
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
          <ConnectForm onConnected={onConnected} />
        </section>
      </main>
    </div>
  );
}
