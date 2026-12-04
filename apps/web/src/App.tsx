import { useEffect, useState } from 'react';
import { api } from './api';
import { IconSpinner } from './icons';
import type { AuthSession, Session } from './types';
import { Login } from './components/Login';
import { Workspace } from './components/Workspace';

export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [acceptingInvite, setAcceptingInvite] = useState(false);

  const inviteToken = (() => {
    const match = /^\/invite\/([^/]+)\/?$/.exec(window.location.pathname);
    return match ? decodeURIComponent(match[1]) : null;
  })();

  useEffect(() => {
    let cancelled = false;
    api
      .me()
      .then((next) => {
        if (!cancelled) setSession(next);
      })
      .catch(() => {
        if (!cancelled) setSession(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!inviteToken || !session?.user || inviteError) return;
    let cancelled = false;
    setAcceptingInvite(true);
    api
      .acceptInvitation(inviteToken)
      .then((result) => {
        if (cancelled) return;
        if (result.workspace) {
          localStorage.setItem('vault.lastWorkspace', result.workspace.id);
        }
        window.history.replaceState({}, '', '/');
        setSession({ user: session.user, workspaces: result.workspaces });
      })
      .catch((err) => {
        if (!cancelled) setInviteError(err instanceof Error ? err.message : 'Не удалось принять приглашение');
      })
      .finally(() => {
        if (!cancelled) setAcceptingInvite(false);
      });
    return () => {
      cancelled = true;
    };
  }, [inviteToken, session?.user, inviteError]);

  if (loading || acceptingInvite) {
    return (
      <div className="splash">
        <IconSpinner className="spin" />
        <span>{acceptingInvite ? 'Принимаю приглашение…' : 'Загрузка…'}</span>
      </div>
    );
  }

  const authed: AuthSession | null = session?.user
    ? { user: session.user, workspaces: session.workspaces }
    : null;

  if (inviteError) {
    return (
      <div className="splash">
        <strong>Приглашение не принято</strong>
        <span>{inviteError}</span>
        <button
          className="btn"
          onClick={() => {
            window.history.replaceState({}, '', '/');
            setInviteError(null);
          }}
        >
          Продолжить
        </button>
      </div>
    );
  }

  if (!authed) {
    return <Login onAuth={setSession} />;
  }

  return (
    <Workspace
      session={authed}
      onLogout={async () => {
        await api.logout().catch(() => undefined);
        setSession(null);
      }}
    />
  );
}
